import { RecordingError } from './recording.errors.ts';
import { pickRecorderMimeType } from './recording.mime.ts';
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

interface StopDeferred {
  resolve: (blob: Blob) => void;
  reject: (error: unknown) => void;
}

/**
 * Records a MediaStream into one file.
 *
 * The engine never owns or stops the stream's tracks: the capture manager is
 * still the owner. It only observes the video track's "ended" event so that
 * the browser's own Stop Sharing button funnels into the same finalization
 * path as the app's Stop Recording button.
 */
export class RecordingEngine {
  private state: RecordingState = 'idle';
  private blob: Blob | null = null;
  private mimeType: string | null = null;
  private error: RecordingError | null = null;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private releaseInput: (() => void) | undefined;
  private chosenMimeType: string | null = null;
  private chunks: Blob[] = [];
  private stopPromise: Promise<Blob> | null = null;
  private stopDeferred: StopDeferred | null = null;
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

  start(stream: MediaStream, releaseInput?: () => void): void {
    if (this.isActive() || this.state === 'finalizing') {
      throw new RecordingError(
        'invalid-state',
        'A recording is already active or finalizing.',
      );
    }

    if (!stream.getVideoTracks().some((track) => track.readyState === 'live')) {
      throw new RecordingError('no-live-track');
    }

    const Recorder = globalThis.MediaRecorder;

    if (typeof Recorder !== 'function') {
      throw new RecordingError(
        'unsupported',
        'MediaRecorder is not available in this browser or context.',
      );
    }

    const mimeType = pickRecorderMimeType(Recorder);
    let recorder: MediaRecorder;

    try {
      recorder = new Recorder(stream, mimeType ? { mimeType } : undefined);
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
      recorder.start();
    } catch (error) {
      this.removeRecorderListeners(recorder);
      throw new RecordingError(
        'recorder-error',
        'The browser could not start recording.',
        { cause: error },
      );
    }

    this.recorder = recorder;
    this.stream = stream;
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

    this.observeTracks(stream);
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

    const recorder = this.recorder;
    const type = recorder?.mimeType || this.chosenMimeType || '';
    const blob = new Blob(this.chunks, type ? { type } : undefined);
    const deferred = this.stopDeferred;

    this.clearSession();

    this.chunks = [];
    this.blob = blob;
    this.mimeType = blob.type || null;
    this.error = null;
    this.chosenMimeType = null;
    this.state = 'completed';
    this.stopPromise = null;
    this.stopDeferred = null;
    this.commit();

    deferred?.resolve(blob);
  };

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

  private observeTracks(stream: MediaStream): void {
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', this.handleTrackEnded);
      this.observedTracks.push(track);
    }
  }

  private handleTrackEnded = (event: Event): void => {
    const track = event.target as MediaStreamTrack | null;

    // Ignore stale events from an earlier recording session.
    if (!track || !this.stream?.getVideoTracks().includes(track)) {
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
    this.detachTracks();

    if (this.recorder) {
      this.removeRecorderListeners(this.recorder);
    }

    this.recorder = null;
    this.stream = null;
    const releaseInput = this.releaseInput;
    this.releaseInput = undefined;
    releaseInput?.();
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
