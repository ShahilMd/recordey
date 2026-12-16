import { CaptureError, toCaptureError } from '../capture.errors.ts';
import type { CaptureState } from '../capture.types.ts';

interface MicrophoneSnapshot {
  state: CaptureState;
  stream: MediaStream | null;
}

const IDLE: MicrophoneSnapshot = { state: 'idle', stream: null };

export class MicrophoneCaptureManager {
  private snapshot = IDLE;
  private requestId = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): MicrophoneSnapshot => this.snapshot;

  async startCapture(): Promise<void> {
    if (this.snapshot.state !== 'idle') return;
    const devices = globalThis.navigator?.mediaDevices;
    if (!devices?.getUserMedia) {
      throw new CaptureError('unsupported', 'Microphone access is unavailable in this browser.');
    }

    const requestId = ++this.requestId;
    this.commit({ state: 'requesting', stream: null });

    try {
      const stream = await devices.getUserMedia({ audio: true, video: false });
      const track = stream.getAudioTracks().find((candidate) => candidate.readyState === 'live');
      if (requestId !== this.requestId || !track) {
        stream.getTracks().forEach((candidate) => candidate.stop());
        throw new CaptureError(requestId !== this.requestId ? 'cancelled' : 'no-live-track',
          'The browser did not provide a live microphone track.');
      }

      track.addEventListener('ended', this.stopCapture);
      this.commit({ state: 'capturing', stream });
    } catch (error) {
      if (requestId !== this.requestId) throw new CaptureError('cancelled');
      this.commit(IDLE);
      throw toCaptureError(error);
    }
  }

  stopCapture = (): void => {
    this.requestId += 1;
    const { state, stream } = this.snapshot;
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', this.stopCapture);
      if (track.readyState === 'live') track.stop();
    }
    if (state !== 'idle') this.commit(IDLE);
  };

  dispose(): void {
    this.listeners.clear();
    this.stopCapture();
  }

  private commit(snapshot: MicrophoneSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
