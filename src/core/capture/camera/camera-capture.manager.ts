import { CaptureError, toCaptureError } from '../capture.errors.ts';
import { hasLiveVideoTrack, readActualSettings } from '../capture.media.ts';
import { DEFAULT_CAMERA_CONFIG, toVideoConstraints } from '../capture.presets.ts';
import type {
  ActualCaptureSettings,
  CameraCaptureConfig,
  CameraListener,
  CameraSnapshot,
  CaptureHealth,
  CaptureState,
} from '../capture.types';

const IDLE_SNAPSHOT: CameraSnapshot = {
  state: 'idle',
  stream: null,
  requested: null,
  actual: null,
  health: 'idle',
};

export class CameraCaptureManager {
  private cameraState: CaptureState = 'idle';
  private cameraStream: MediaStream | null = null;
  private cameraHealth: CaptureHealth = 'idle';
  private requested: CameraCaptureConfig | null = null;
  private actual: ActualCaptureSettings | null = null;
  private requestId = 0;
  private listeners = new Set<CameraListener>();
  private snapshot: CameraSnapshot = IDLE_SNAPSHOT;

  subscribe = (listener: CameraListener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CameraSnapshot => this.snapshot;

  getState(): CaptureState {
    return this.cameraState;
  }

  getStream(): MediaStream | null {
    return this.cameraStream;
  }

  getHealth(): CaptureHealth {
    return this.cameraHealth;
  }

  async startCapture(config: CameraCaptureConfig = DEFAULT_CAMERA_CONFIG): Promise<MediaStream> {
    const mediaDevices = globalThis.navigator?.mediaDevices;

    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      throw new CaptureError(
        'unsupported',
        'Camera access requires a secure context (HTTPS or localhost) and a browser that supports getUserMedia.',
      );
    }

    if (this.cameraState !== 'idle') {
      throw new CaptureError('invalid-state', 'Camera capture is already active or pending.');
    }

    const requestId = ++this.requestId;

    this.cameraState = 'requesting';
    this.cameraHealth = 'idle';
    this.requested = { ...config };
    this.actual = null;
    this.commit();

    let captureStream: MediaStream;

    try {
      captureStream = await mediaDevices.getUserMedia({
        video: toVideoConstraints(config, config.deviceId),
        audio: config.audio,
      });
    } catch (error) {
      // Invalidated request: report cancellation, never the stale browser error.
      if (requestId !== this.requestId) {
        throw new CaptureError('cancelled', undefined, { cause: error });
      }

      // Current request: this is a real failure for the active session.
      this.cameraState = 'idle';
      this.cameraHealth = 'idle';
      this.requested = null;
      this.commit();
      throw toCaptureError(error);
    }

    // The request was cancelled or the manager was disposed while the
    // permission prompt was open. Release the tracks we just received.
    if (requestId !== this.requestId) {
      captureStream.getTracks().forEach((track) => track.stop());
      throw new CaptureError('cancelled');
    }

    if (!hasLiveVideoTrack(captureStream)) {
      captureStream.getTracks().forEach((track) => track.stop());
      this.cameraState = 'idle';
      this.cameraHealth = 'idle';
      this.requested = null;
      this.commit();
      throw new CaptureError('no-live-track');
    }

    this.cameraStream = captureStream;
    this.cameraState = 'capturing';
    this.cameraHealth = this.deriveHealth(captureStream);
    this.actual = readActualSettings(captureStream);
    this.attachStream(captureStream);
    this.commit();

    return captureStream;
  }

  handleTrackEnded(track: MediaStreamTrack): boolean {
    const stream = this.cameraStream;

    // Reject stale events from a previous capture session.
    if (!stream || !stream.getTracks().includes(track)) {
      return false;
    }

    // A live or muted track is not a termination; mute/unmute only
    // affects health, it does not end the session.
    if (track.readyState !== 'ended') {
      return false;
    }

    this.releaseStream(stream, track);
    this.cameraStream = null;
    this.cameraState = 'idle';
    this.cameraHealth = 'ended';
    this.requested = null;
    this.actual = null;
    this.commit();

    return true;
  }

  stopCapture(): void {
    // Any pending request is now invalid; a late resolution will be discarded.
    this.requestId += 1;

    const stream = this.cameraStream;
    const wasActive =
      stream !== null ||
      this.cameraState !== 'idle' ||
      this.requested !== null ||
      this.actual !== null;

    this.cameraStream = null;
    this.cameraState = 'idle';
    this.cameraHealth = 'idle';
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

    const stream = this.cameraStream;

    this.cameraStream = null;
    this.cameraState = 'idle';
    this.cameraHealth = 'idle';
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
      this.handleTrackEnded(track);
    }
  };

  private handleTrackHealthEvent = (): void => {
    this.refreshHealth();
  };

  private refreshHealth(): void {
    if (!this.cameraStream) {
      return;
    }

    this.cameraHealth = this.deriveHealth(this.cameraStream);
    this.commit();
  }

  private deriveHealth(stream: MediaStream): CaptureHealth {
    const tracks = stream.getTracks();

    if (tracks.length === 0) {
      return 'idle';
    }

    if (tracks.every((track) => track.readyState === 'ended')) {
      return 'ended';
    }

    return tracks.every((track) => track.muted) ? 'muted' : 'live';
  }

  private attachStream(stream: MediaStream): void {
    stream.getTracks().forEach((track) => {
      track.addEventListener('ended', this.handleTrackEndedEvent);
      track.addEventListener('mute', this.handleTrackHealthEvent);
      track.addEventListener('unmute', this.handleTrackHealthEvent);
    });
  }

  private releaseStream(stream: MediaStream, endedTrack?: MediaStreamTrack): void {
    stream.getTracks().forEach((track) => {
      track.removeEventListener('ended', this.handleTrackEndedEvent);
      track.removeEventListener('mute', this.handleTrackHealthEvent);
      track.removeEventListener('unmute', this.handleTrackHealthEvent);

      if (track !== endedTrack && track.readyState !== 'ended') {
        track.stop();
      }
    });
  }

  private commit(): void {
    this.snapshot = {
      state: this.cameraState,
      stream: this.cameraStream,
      requested: this.requested,
      actual: this.actual,
      health: this.cameraHealth,
    };

    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
