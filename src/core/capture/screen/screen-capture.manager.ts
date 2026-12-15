import { CaptureError, toCaptureError } from '../capture.errors.ts';
import { hasLiveVideoTrack, readActualSettings } from '../capture.media.ts';
import { DEFAULT_SCREEN_CONFIG, toVideoConstraints } from '../capture.presets.ts';
import type {
  ActualCaptureSettings,
  CaptureListener,
  CaptureSnapshot,
  CaptureState,
  ScreenCaptureConfig,
} from '../capture.types';

const IDLE_SNAPSHOT: CaptureSnapshot = {
  state: 'idle',
  stream: null,
  requested: null,
  actual: null,
};

export class ScreenCaptureManager {
  private state: CaptureState = 'idle';
  private stream: MediaStream | null = null;
  private requested: ScreenCaptureConfig | null = null;
  private actual: ActualCaptureSettings | null = null;
  private requestId = 0;
  private listeners = new Set<CaptureListener>();
  private snapshot: CaptureSnapshot = IDLE_SNAPSHOT;

  subscribe = (listener: CaptureListener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CaptureSnapshot => this.snapshot;

  getState(): CaptureState {
    return this.state;
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  async startCapture(config: ScreenCaptureConfig = DEFAULT_SCREEN_CONFIG): Promise<MediaStream> {
    const mediaDevices = globalThis.navigator?.mediaDevices;

    if (!mediaDevices || typeof mediaDevices.getDisplayMedia !== 'function') {
      throw new CaptureError(
        'unsupported',
        'Screen capture is not supported in this browser or context.',
      );
    }

    if (this.state !== 'idle') {
      throw new CaptureError('invalid-state', 'Screen capture is already active or pending.');
    }

    const requestId = ++this.requestId;

    this.state = 'requesting';
    this.requested = { ...config };
    this.actual = null;
    this.commit();

    let captureStream: MediaStream;

    try {
      captureStream = await mediaDevices.getDisplayMedia({
        video: toVideoConstraints(config),
        audio: config.audio,
      });
    } catch (error) {
      // Invalidated request: report cancellation, never the stale browser error.
      if (requestId !== this.requestId) {
        throw new CaptureError('cancelled', undefined, { cause: error });
      }

      // Current request: this is a real failure for the active session.
      this.state = 'idle';
      this.requested = null;
      this.commit();
      throw toCaptureError(error);
    }

    // The request was cancelled or the manager was disposed while the
    // browser's picker was open. Never adopt a stream we no longer own.
    if (requestId !== this.requestId) {
      captureStream.getTracks().forEach((track) => track.stop());
      throw new CaptureError('cancelled');
    }

    if (!hasLiveVideoTrack(captureStream)) {
      captureStream.getTracks().forEach((track) => track.stop());
      this.state = 'idle';
      this.requested = null;
      this.commit();
      throw new CaptureError('no-live-track');
    }

    this.stream = captureStream;
    this.actual = readActualSettings(captureStream);
    this.state = 'capturing';
    this.attachStream(captureStream);
    this.commit();

    return captureStream;
  }

  handleTrackEnd(track: MediaStreamTrack): boolean {
    const stream = this.stream;

    // Reject stale events from a previous capture session.
    if (!stream || !stream.getTracks().includes(track)) {
      return false;
    }

    // A live track that belongs to the stream is not a termination.
    if (track.readyState !== 'ended') {
      return false;
    }

    this.releaseStream(stream, track);
    this.stream = null;
    this.state = 'idle';
    this.requested = null;
    this.actual = null;
    this.commit();

    return true;
  }

  stopCapture(): void {
    // Any pending request is now invalid; a late resolution will be discarded.
    this.requestId += 1;

    const stream = this.stream;
    const wasActive =
      stream !== null ||
      this.state !== 'idle' ||
      this.requested !== null ||
      this.actual !== null;

    this.stream = null;
    this.state = 'idle';
    this.requested = null;
    this.actual = null;

    if (stream) {
      this.releaseStream(stream);
    }

    if (wasActive) {
      this.commit();
    }
  }

  dispose(): void {
    this.requestId += 1;

    const stream = this.stream;

    this.stream = null;
    this.state = 'idle';
    this.requested = null;
    this.actual = null;

    if (stream) {
      this.releaseStream(stream);
    }

    // Do not notify: the owner is unmounting, so there is nobody to update.
    this.listeners.clear();
    this.snapshot = IDLE_SNAPSHOT;
  }

  private handleTrackEndedEvent = (event: Event): void => {
    const track = event.target as MediaStreamTrack | null;

    if (track) {
      this.handleTrackEnd(track);
    }
  };

  private attachStream(stream: MediaStream): void {
    stream.getTracks().forEach((track) => {
      track.addEventListener('ended', this.handleTrackEndedEvent);
    });
  }

  private releaseStream(stream: MediaStream, endedTrack?: MediaStreamTrack): void {
    stream.getTracks().forEach((track) => {
      track.removeEventListener('ended', this.handleTrackEndedEvent);

      if (track !== endedTrack && track.readyState !== 'ended') {
        track.stop();
      }
    });
  }

  private commit(): void {
    this.snapshot = {
      state: this.state,
      stream: this.stream,
      requested: this.requested,
      actual: this.actual,
    };

    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
