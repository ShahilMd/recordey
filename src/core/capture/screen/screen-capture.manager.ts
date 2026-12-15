import type { CaptureListener, CaptureSnapshot, CaptureState } from '../capture.types';

const IDLE_SNAPSHOT: CaptureSnapshot = { state: 'idle', stream: null };

export class ScreenCaptureManager {
  private state: CaptureState = 'idle';
  private stream: MediaStream | null = null;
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

  async startCapture( ): Promise<MediaStream> {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.mediaDevices?.getDisplayMedia !== 'function'
    ) {
      throw new Error('Screen capture is not supported in this browser.');
    }

    if (this.state !== 'idle') {
      throw new Error('Screen capture is already active or pending.');
    }

    const requestId = ++this.requestId;

    this.state = 'requesting';
    this.commit();

    let captureStream: MediaStream;

    try {
      captureStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    } catch (error) {
      // Invalidated request: report cancellation, never the stale browser error.
      if (requestId !== this.requestId) {
        throw new DOMException('Screen capture request was cancelled.', 'AbortError');
      }

      // Current request: this is a real failure for the active session.
      this.state = 'idle';
      this.commit();
      throw error;
    }

    // The request was cancelled or the manager was disposed while the
    // browser's picker was open. Never adopt a stream we no longer own.
    if (requestId !== this.requestId) {
      captureStream.getTracks().forEach((track) => track.stop());
      throw new DOMException('Screen capture request was cancelled.', 'AbortError');
    }

    if (!this.hasLiveVideoTrack(captureStream)) {
      captureStream.getTracks().forEach((track) => track.stop());
      this.state = 'idle';
      this.commit();

      throw new Error('Screen capture did not provide a live video track.');
    }

    this.stream = captureStream;
    this.state = 'capturing';
    this.attachStream(captureStream);
    this.commit();

    return captureStream;
  }

  private hasLiveVideoTrack(stream: MediaStream): boolean {
    const videoTracks = stream.getVideoTracks();
    return videoTracks.length > 0 && videoTracks.some((t) => t.readyState === 'live');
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
    this.commit();

    return true;
  }

  stopCapture(): void {
    // Any pending request is now invalid; a late resolution will be discarded.
    this.requestId += 1;

    const stream = this.stream;
    const wasActive = stream !== null || this.state !== 'idle';

    this.stream = null;
    this.state = 'idle';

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
    this.snapshot = { state: this.state, stream: this.stream };

    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
