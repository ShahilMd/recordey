import { RecordingError } from './recording.errors.ts';
import { videoBitrateFor } from './recording.bitrate.ts';
import { MIME_CANDIDATES, pickRecorderMimeType } from './recording.mime.ts';
import type {
  RecordingListener,
  RecordingSnapshot,
  RecordingState,
} from './recording.types';

const IDLE_SNAPSHOT: RecordingSnapshot = {
  state: 'idle',
  blob: null,
  mimeType: null,
  error: null,
};

const CHUNK_INTERVAL_MS = 1_000;
const STOP_TIMEOUT_MS = 8_000;
const VP8 = 'video/webm;codecs=vp8,opus';
const COMPOSITED_MIME_CANDIDATES = [VP8, ...MIME_CANDIDATES.filter((type) => type !== VP8)];

/**
 * What to ask the recorder for. The output size comes from the stream's own
 * video track, which is the canvas size when a scene is composited and the
 * captured screen size otherwise - either way it is the size that will land in
 * the file, so it is the size the bitrate has to match.
 */
function recorderOptions(
  stream: MediaStream,
  mimeType: string | null,
): MediaRecorderOptions | undefined {
  const track = stream.getVideoTracks()[0];
  const settings = typeof track?.getSettings === 'function' ? track.getSettings() : {};
  const videoBitsPerSecond = videoBitrateFor(settings.width, settings.height, settings.frameRate);

  const options: MediaRecorderOptions = {};

  if (mimeType) options.mimeType = mimeType;
  if (videoBitsPerSecond) options.videoBitsPerSecond = videoBitsPerSecond;

  return Object.keys(options).length > 0 ? options : undefined;
}

interface StopDeferred {
  resolve: (blob: Blob) => void;
  reject: (error: unknown) => void;
}

/**
 * Records a MediaStream into one file.
 *
 * The capture manager owns the source tracks. The engine observes the source
 * video ending so browser Stop Sharing finalizes even a composited recording.
 */
export class RecordingEngine {
  private state: RecordingState = 'idle';
  private blob: Blob | null = null;
  private mimeType: string | null = null;
  private error: RecordingError | null = null;
  private recorder: MediaRecorder | null = null;
  private releaseInput: (() => void) | undefined;
  private chosenMimeType: string | null = null;
  private chunks: Blob[] = [];
  private stopPromise: Promise<Blob> | null = null;
  private stopDeferred: StopDeferred | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private observedTracks: MediaStreamTrack[] = [];
  private listeners = new Set<RecordingListener>();
  private snapshot: RecordingSnapshot = IDLE_SNAPSHOT;

  subscribe = (listener: RecordingListener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): RecordingSnapshot => this.snapshot;

  start(stream: MediaStream, releaseInput?: () => void, captureSource = stream): void {
    if (this.isActive() || this.state === 'finalizing') {
      throw new RecordingError(
        'invalid-state',
        'A recording is already active or finalizing.',
      );
    }

    if (![stream, captureSource].every((source) =>
      source.getVideoTracks().some((track) => track.readyState === 'live'))) {
      throw new RecordingError('no-live-track');
    }

    const Recorder = globalThis.MediaRecorder;

    if (typeof Recorder !== 'function') {
      throw new RecordingError(
        'unsupported',
        'MediaRecorder is not available in this browser or context.',
      );
    }

    const composed = stream.getVideoTracks()[0] !== captureSource.getVideoTracks()[0];
    const mimeType = pickRecorderMimeType(Recorder, composed ? COMPOSITED_MIME_CANDIDATES : MIME_CANDIDATES);
    let recorder: MediaRecorder;

    try {
      recorder = new Recorder(stream, recorderOptions(stream, mimeType));
    } catch (error) {
      throw new RecordingError(
        'unsupported',
        'No supported recording format was found.',
        { cause: error },
      );
    }

    recorder.addEventListener('dataavailable', this.handleData);
    recorder.addEventListener('stop', this.handleStop);
    recorder.addEventListener('error', this.handleError);

    try {
      recorder.start(CHUNK_INTERVAL_MS);
    } catch (error) {
      this.removeRecorderListeners(recorder);
      throw new RecordingError(
        'recorder-error',
        'The browser could not start recording.',
        { cause: error },
      );
    }

    this.recorder = recorder;
    this.releaseInput = releaseInput;
    this.chosenMimeType = mimeType;
    this.state = 'recording';
    this.chunks = [];
    this.blob = null;
    this.mimeType = null;
    this.error = null;

    // The promise exists from the moment recording starts, so a browser
    // error can settle it even if nobody has called stop() yet.
    this.stopPromise = new Promise<Blob>((resolve, reject) => {
      this.stopDeferred = { resolve, reject };
    });

    // A recorder error can reject this promise before stop() is called; keep
    // the rejection handled while still allowing callers to await it.
    this.stopPromise.catch(() => {});

    this.observeTracks(stream, captureSource);
    this.commit();
  }

  pause(): void {
    this.changePauseState('pause', 'recording', 'paused');
  }

  resume(): void {
    this.changePauseState('resume', 'paused', 'recording');
  }

  private changePauseState(
    action: 'pause' | 'resume',
    expected: 'recording' | 'paused',
    next: 'recording' | 'paused',
  ): void {
    const recorder = this.recorder;
    if (this.state !== expected || !recorder || recorder.state !== expected) {
      throw new RecordingError('invalid-state', `Cannot ${action} the recording right now.`);
    }

    try {
      recorder[action]();
    } catch (error) {
      throw new RecordingError('recorder-error', `The browser could not ${action} recording.`, {
        cause: error,
      });
    }

    this.state = next;
    this.commit();
  }

  private isActive(): boolean {
    return this.state === 'recording' || this.state === 'paused';
  }

  /**
   * Resolves once the final chunk has been produced. Repeated calls share one
   * promise, and the browser Stop Sharing path settles the same deferred.
   */
  stop(): Promise<Blob> {
    if (this.state === 'finalizing') {
      return (
        this.stopPromise ??
        Promise.reject(new RecordingError('invalid-state', 'Finalization is unavailable.'))
      );
    }

    if (this.state === 'completed' && this.blob) {
      return Promise.resolve(this.blob);
    }

    if (!this.isActive()) {
      return Promise.reject(
        new RecordingError('invalid-state', 'There is no active recording to stop.'),
      );
    }

    const promise = this.stopPromise;
    this.requestStop();

    return (
      promise ??
      Promise.reject(new RecordingError('recorder-error', 'The recorder is unavailable.'))
    );
  }

  dispose(): void {
    const recorder = this.recorder;
    const deferred = this.stopDeferred;

    // Remove every listener before stopping, so the recorder cannot emit
    // into a disposed engine.
    this.clearSession();

    this.chunks = [];
    this.blob = null;
    this.mimeType = null;
    this.error = null;
    this.chosenMimeType = null;
    this.state = 'idle';
    this.stopPromise = null;
    this.stopDeferred = null;

    if (recorder) {
      try {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      } catch {
        // Already inactive; nothing to release.
      }
    }

    deferred?.reject(
      new RecordingError('invalid-state', 'The recording engine was disposed.'),
    );

    this.listeners.clear();
    this.snapshot = IDLE_SNAPSHOT;
  }

  private requestStop(): void {
    // Both the app button and the browser's Stop Sharing button land here;
    // only the first transition into finalizing wins.
    if (!this.isActive()) {
      return;
    }

    const recorder = this.recorder;

    this.state = 'finalizing';
    this.detachTracks();
    this.commit();

    if (!recorder) {
      this.fail(new RecordingError('recorder-error', 'The recorder was not available.'));
      return;
    }

    this.stopTimer = setTimeout(() => {
      if (this.state !== 'finalizing') return;
      if (this.chunks.length > 0) {
        this.complete(new RecordingError(
          'recorder-error',
          'The browser did not finish saving. The available video was recovered and may end early.',
        ));
      } else {
        this.fail(new RecordingError('recorder-error', 'The browser did not return a video. Start a new recording.'));
      }
    }, STOP_TIMEOUT_MS);

    // If the recorder already auto-stopped (for example when the last track
    // ended), the final events are queued; just wait for them.
    if (recorder.state === 'inactive') {
      return;
    }

    try {
      recorder.stop();
    } catch (error) {
      this.fail(
        new RecordingError('recorder-error', 'The recorder could not be stopped.', {
          cause: error,
        }),
      );
    }
  }

  private handleData = (event: Event): void => {
    const data = (event as { data?: unknown }).data;

    // Browsers may emit a final zero-byte chunk; it carries no information.
    if (data instanceof Blob && data.size > 0) {
      this.chunks.push(data);
    }
  };

  private handleStop = (): void => {
    if (!this.isActive() && this.state !== 'finalizing') {
      return;
    }
    this.complete();
  };

  private complete(warning?: RecordingError): void {
    const recorder = this.recorder;
    const type = recorder?.mimeType || this.chosenMimeType || '';
    const blob = new Blob(this.chunks, type ? { type } : undefined);
    if (blob.size === 0) {
      this.fail(new RecordingError('recorder-error', 'The browser returned an empty recording. Record for a few seconds and try again.'));
      return;
    }
    const deferred = this.stopDeferred;

    this.clearSession();

    this.chunks = [];
    this.blob = blob;
    this.mimeType = blob.type || null;
    this.error = warning ?? null;
    this.chosenMimeType = null;
    this.state = 'completed';
    this.stopPromise = null;
    this.stopDeferred = null;
    this.commit();

    deferred?.resolve(blob);
  }

  private handleError = (event: Event): void => {
    if (this.state === 'idle' || this.state === 'completed') {
      return;
    }

    const cause = (event as { error?: unknown }).error ?? event;
    this.fail(new RecordingError('recorder-error', undefined, { cause }));
  };

  private fail(error: RecordingError): void {
    const deferred = this.stopDeferred;

    this.clearSession();

    this.chunks = [];
    this.blob = null;
    this.mimeType = null;
    this.chosenMimeType = null;
    this.error = error;
    this.state = 'idle';
    this.stopPromise = null;
    this.stopDeferred = null;
    this.commit();

    deferred?.reject(error);
  }

  private observeTracks(stream: MediaStream, captureSource: MediaStream): void {
    for (const track of new Set([...stream.getVideoTracks(), ...captureSource.getVideoTracks()])) {
      track.addEventListener('ended', this.handleTrackEnded);
      this.observedTracks.push(track);
    }
  }

  private handleTrackEnded = (event: Event): void => {
    const track = event.target as MediaStreamTrack | null;

    // Ignore stale events from an earlier recording session.
    if (!track || !this.observedTracks.includes(track)) {
      return;
    }

    this.requestStop();
  };

  private detachTracks(): void {
    for (const track of this.observedTracks) {
      track.removeEventListener('ended', this.handleTrackEnded);
    }

    this.observedTracks = [];
  }

  private removeRecorderListeners(recorder: MediaRecorder): void {
    recorder.removeEventListener('dataavailable', this.handleData);
    recorder.removeEventListener('stop', this.handleStop);
    recorder.removeEventListener('error', this.handleError);
  }

  private clearSession(): void {
    clearTimeout(this.stopTimer);
    this.stopTimer = undefined;
    this.detachTracks();

    if (this.recorder) {
      this.removeRecorderListeners(this.recorder);
    }

    this.recorder = null;
    const releaseInput = this.releaseInput;
    this.releaseInput = undefined;
    try {
      releaseInput?.();
    } catch (error) {
      // Cleanup runs after the final chunk and must not discard the file.
      console.warn('Could not release recording inputs.', error);
    }
  }

  private commit(): void {
    this.snapshot = {
      state: this.state,
      blob: this.blob,
      mimeType: this.mimeType,
      error: this.error,
    };

    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
