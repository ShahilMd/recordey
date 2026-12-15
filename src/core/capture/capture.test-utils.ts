export class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  muted = false;
  stopCalls = 0;
  settings: MediaTrackSettings = {};

  stop(): void {
    // Real tracks do not fire "ended" when stopped by their owner.
    this.stopCalls += 1;
    this.readyState = 'ended';
  }

  endExternally(): void {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.dispatchEvent(new Event(muted ? 'mute' : 'unmute'));
  }

  getSettings(): MediaTrackSettings {
    return this.settings;
  }
}

export class FakeStream {
  tracks: FakeTrack[];
  audioTracks: FakeTrack[];

  constructor(tracks: FakeTrack[], audioTracks: FakeTrack[] = []) {
    this.tracks = tracks;
    this.audioTracks = audioTracks;
  }

  getTracks(): FakeTrack[] {
    return [...this.tracks, ...this.audioTracks];
  }

  getVideoTracks(): FakeTrack[] {
    return this.tracks;
  }

  getAudioTracks(): FakeTrack[] {
    return this.audioTracks;
  }
}

export interface FakeMediaDevices extends EventTarget {
  getDisplayMedia?: (constraints?: unknown) => Promise<MediaStream>;
  getUserMedia?: (constraints?: unknown) => Promise<MediaStream>;
  enumerateDevices?: () => Promise<MediaDeviceInfo[]>;
}

export const asStream = (stream: FakeStream): MediaStream => stream as unknown as MediaStream;

export const asTrack = (track: FakeTrack): MediaStreamTrack =>
  track as unknown as MediaStreamTrack;

export function installMediaDevices(devices: Partial<FakeMediaDevices>): FakeMediaDevices {
  const mediaDevices = Object.assign(new EventTarget(), devices) as FakeMediaDevices;

  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices },
    configurable: true,
  });

  return mediaDevices;
}

export function fakeMediaDevice(
  deviceId: string,
  label: string,
  kind: MediaDeviceKind = 'videoinput',
): MediaDeviceInfo {
  return { deviceId, label, kind, groupId: '' } as MediaDeviceInfo;
}

export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

export function restoreNavigator(): void {
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  }
}
