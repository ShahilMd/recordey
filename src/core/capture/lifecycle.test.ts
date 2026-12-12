import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { CameraCaptureManager } from './camera/camera-capture.manager.ts';
import type { CameraSnapshot, CaptureSnapshot } from './capture.types';
import { ScreenCaptureManager } from './screen/screen-capture.manager.ts';

class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  muted = false;
  stopCalls = 0;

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
}

class FakeStream {
  tracks: FakeTrack[];

  constructor(tracks: FakeTrack[]) {
    this.tracks = tracks;
  }

  getTracks(): FakeTrack[] {
    return this.tracks;
  }

  getVideoTracks(): FakeTrack[] {
    return this.tracks;
  }
}

const asStream = (stream: FakeStream): MediaStream => stream as unknown as MediaStream;
const asTrack = (track: FakeTrack): MediaStreamTrack =>
  track as unknown as MediaStreamTrack;

function installMediaDevices(devices: {
  getDisplayMedia?: () => Promise<MediaStream>;
  getUserMedia?: () => Promise<MediaStream>;
}): void {
  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: devices },
    configurable: true,
  });
}

function deferred<T>(): {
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

const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

afterEach(() => {
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  }
});

test('screen and camera capture operate independently', async () => {
  const screenStream = new FakeStream([new FakeTrack()]);
  const cameraStream = new FakeStream([new FakeTrack()]);

  installMediaDevices({
    getDisplayMedia: async () => asStream(screenStream),
    getUserMedia: async () => asStream(cameraStream),
  });

  const screenManager = new ScreenCaptureManager();
  const cameraManager = new CameraCaptureManager();

  await screenManager.startCapture();
  await cameraManager.startCapture();

  assert.equal(screenManager.getState(), 'capturing');
  assert.equal(cameraManager.getState(), 'capturing');

  screenManager.stopCapture();

  assert.equal(screenManager.getState(), 'idle');
  assert.equal(cameraManager.getState(), 'capturing');
});

test('external screen termination resets the manager and releases the stream', async () => {
  const track = new FakeTrack();
  const sibling = new FakeTrack();
  const stream = new FakeStream([track, sibling]);

  installMediaDevices({ getDisplayMedia: async () => asStream(stream) });

  const manager = new ScreenCaptureManager();
  const snapshots: CaptureSnapshot[] = [];

  manager.subscribe((snapshot) => snapshots.push(snapshot));
  await manager.startCapture();

  track.endExternally();

  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getStream(), null);
  assert.equal(manager.getSnapshot().stream, null);
  assert.equal(sibling.stopCalls, 1, 'sibling tracks are released');
  assert.equal(track.stopCalls, 0, 'the already ended track is not stopped twice');
  assert.equal(snapshots.at(-1)?.state, 'idle');
});

test('screen termination rejects a live track that belongs to the stream', async () => {
  const track = new FakeTrack();
  const stream = new FakeStream([track]);

  installMediaDevices({ getDisplayMedia: async () => asStream(stream) });

  const manager = new ScreenCaptureManager();
  await manager.startCapture();

  assert.equal(manager.handleTrackEnd(asTrack(track)), false);
  assert.equal(manager.getState(), 'capturing');
  assert.equal(manager.getStream(), asStream(stream));
});

test('screen termination rejects stale tracks and is idempotent', async () => {
  const firstTrack = new FakeTrack();
  const secondTrack = new FakeTrack();

  installMediaDevices({
    getDisplayMedia: async () => asStream(new FakeStream([firstTrack])),
  });

  const manager = new ScreenCaptureManager();
  await manager.startCapture();

  const staleTrack = firstTrack;
  firstTrack.endExternally();
  assert.equal(manager.getState(), 'idle');

  installMediaDevices({ getDisplayMedia: async () => asStream(new FakeStream([secondTrack])) });
  await manager.startCapture();

  assert.equal(manager.handleTrackEnd(asTrack(staleTrack)), false);
  assert.equal(manager.getState(), 'capturing');

  secondTrack.endExternally();
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.handleTrackEnd(asTrack(secondTrack)), false, 'second event ignored');
});

test('camera external termination resets state and reports ended health', async () => {
  const track = new FakeTrack();
  const stream = new FakeStream([track]);

  installMediaDevices({ getUserMedia: async () => asStream(stream) });

  const manager = new CameraCaptureManager();
  await manager.startCapture();

  track.endExternally();

  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getStream(), null);
  assert.equal(manager.getHealth(), 'ended');
  assert.equal(manager.getSnapshot().health, 'ended');
});

test('camera mute and unmute update health without ending the session', async () => {
  const track = new FakeTrack();
  const stream = new FakeStream([track]);

  installMediaDevices({ getUserMedia: async () => asStream(stream) });

  const manager = new CameraCaptureManager();
  const snapshots: CameraSnapshot[] = [];

  manager.subscribe((snapshot) => snapshots.push(snapshot));
  await manager.startCapture();

  assert.equal(manager.getHealth(), 'live');

  track.setMuted(true);

  assert.equal(manager.getHealth(), 'muted');
  assert.equal(manager.getState(), 'capturing');
  assert.notEqual(manager.getStream(), null);

  track.setMuted(false);

  assert.equal(manager.getHealth(), 'live');
  assert.equal(manager.getState(), 'capturing');
  assert.equal(snapshots.at(-1)?.health, 'live');
});

test('camera termination handler rejects live tracks and stale sessions', async () => {
  const track = new FakeTrack();
  const stream = new FakeStream([track]);

  installMediaDevices({ getUserMedia: async () => asStream(stream) });

  const manager = new CameraCaptureManager();
  await manager.startCapture();

  assert.equal(manager.handleTrackEnded(asTrack(track)), false);
  assert.equal(manager.getState(), 'capturing');

  track.endExternally();
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.handleTrackEnded(asTrack(track)), false);
});

test('stopping while a screen request is pending discards the late stream', async () => {
  const track = new FakeTrack();
  const pendingStream = deferred<MediaStream>();

  installMediaDevices({ getDisplayMedia: () => pendingStream.promise });

  const manager = new ScreenCaptureManager();
  const pendingCapture = manager.startCapture();

  assert.equal(manager.getState(), 'requesting');

  manager.stopCapture();
  assert.equal(manager.getState(), 'idle');

  pendingStream.resolve(asStream(new FakeStream([track])));

  await assert.rejects(pendingCapture, isAbortError);
  assert.equal(track.stopCalls, 1, 'late tracks are stopped');
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getStream(), null);
});

test('disposing while a camera request is pending discards the late stream', async () => {
  const track = new FakeTrack();
  const pendingStream = deferred<MediaStream>();

  installMediaDevices({ getUserMedia: () => pendingStream.promise });

  const manager = new CameraCaptureManager();
  let notifications = 0;
  manager.subscribe(() => {
    notifications += 1;
  });

  const pendingCapture = manager.startCapture();
  manager.dispose();

  const notificationsAtDispose = notifications;
  pendingStream.resolve(asStream(new FakeStream([track])));

  await assert.rejects(pendingCapture, isAbortError);
  assert.equal(track.stopCalls, 1);
  assert.equal(manager.getState(), 'idle');
  assert.equal(notifications, notificationsAtDispose, 'disposed manager stops emitting');
});

test('dispose releases active tracks and detaches listeners', async () => {
  const track = new FakeTrack();
  const stream = new FakeStream([track]);

  installMediaDevices({ getDisplayMedia: async () => asStream(stream) });

  const manager = new ScreenCaptureManager();
  await manager.startCapture();

  manager.dispose();

  assert.equal(track.stopCalls, 1);
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getStream(), null);

  track.endExternally();
  assert.equal(manager.getState(), 'idle', 'no listener left to react to ended');
});

test('starting capture after dispose is allowed', async () => {
  const first = new FakeStream([new FakeTrack()]);
  const second = new FakeStream([new FakeTrack()]);

  installMediaDevices({ getDisplayMedia: async () => asStream(first) });

  const manager = new ScreenCaptureManager();
  await manager.startCapture();
  manager.dispose();

  installMediaDevices({ getDisplayMedia: async () => asStream(second) });

  await manager.startCapture();
  assert.equal(manager.getState(), 'capturing');
});

test('a stale screen permission failure is reported as cancellation', async () => {
  const first = deferred<MediaStream>();
  const second = deferred<MediaStream>();
  const secondTrack = new FakeTrack();
  const secondStream = new FakeStream([secondTrack]);
  let call = 0;

  installMediaDevices({
    getDisplayMedia: () => (++call === 1 ? first.promise : second.promise),
  });

  const manager = new ScreenCaptureManager();
  const pendingA = manager.startCapture();
  manager.stopCapture();
  const pendingB = manager.startCapture();

  second.resolve(asStream(secondStream));
  await pendingB;

  first.reject(new DOMException('Permission denied', 'NotAllowedError'));
  await assert.rejects(pendingA, isAbortError);

  assert.equal(manager.getState(), 'capturing');
  assert.equal(manager.getStream(), asStream(secondStream));
});

test('a stale camera permission failure is reported as cancellation', async () => {
  const first = deferred<MediaStream>();
  const second = deferred<MediaStream>();
  const secondTrack = new FakeTrack();
  const secondStream = new FakeStream([secondTrack]);
  let call = 0;

  installMediaDevices({
    getUserMedia: () => (++call === 1 ? first.promise : second.promise),
  });

  const manager = new CameraCaptureManager();
  const pendingA = manager.startCapture();
  manager.stopCapture();
  const pendingB = manager.startCapture();

  second.resolve(asStream(secondStream));
  await pendingB;

  first.reject(new DOMException('Permission denied', 'NotAllowedError'));
  await assert.rejects(pendingA, isAbortError);

  assert.equal(manager.getState(), 'capturing');
  assert.equal(manager.getStream(), asStream(secondStream));
});

test('an ended screen stream is rejected', async () => {
  const ended = new FakeTrack();
  ended.readyState = 'ended';

  installMediaDevices({
    getDisplayMedia: async () => asStream(new FakeStream([ended])),
  });

  const manager = new ScreenCaptureManager();
  await assert.rejects(manager.startCapture(), /live video track/);
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getStream(), null);
  assert.equal(ended.stopCalls, 1);
});

test('an ended camera stream is rejected', async () => {
  const ended = new FakeTrack();
  ended.readyState = 'ended';

  installMediaDevices({
    getUserMedia: async () => asStream(new FakeStream([ended])),
  });

  const manager = new CameraCaptureManager();
  await assert.rejects(manager.startCapture(), /live video track/);
  assert.equal(manager.getState(), 'idle');
  assert.equal(manager.getHealth(), 'idle');
  assert.equal(manager.getStream(), null);
  assert.equal(ended.stopCalls, 1);
});

test('a stream without video tracks is rejected', async () => {
  installMediaDevices({
    getDisplayMedia: async () => asStream(new FakeStream([])),
    getUserMedia: async () => asStream(new FakeStream([])),
  });

  const screenManager = new ScreenCaptureManager();
  const cameraManager = new CameraCaptureManager();

  await assert.rejects(screenManager.startCapture(), /live video track/);
  await assert.rejects(cameraManager.startCapture(), /live video track/);

  assert.equal(screenManager.getState(), 'idle');
  assert.equal(cameraManager.getState(), 'idle');
});

test('a current screen permission failure is surfaced as a real error', async () => {
  installMediaDevices({
    getDisplayMedia: async () => {
      throw new DOMException('Permission denied', 'NotAllowedError');
    },
  });

  const manager = new ScreenCaptureManager();

  await assert.rejects(
    manager.startCapture(),
    (error: unknown) =>
      error instanceof DOMException && error.name === 'NotAllowedError',
  );

  assert.equal(manager.getState(), 'idle');
});

test('a current camera permission failure is surfaced as a real error', async () => {
  installMediaDevices({
    getUserMedia: async () => {
      throw new DOMException('Permission denied', 'NotAllowedError');
    },
  });

  const manager = new CameraCaptureManager();

  await assert.rejects(
    manager.startCapture(),
    (error: unknown) =>
      error instanceof DOMException && error.name === 'NotAllowedError',
  );

  assert.equal(manager.getState(), 'idle');
});
