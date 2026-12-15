import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { CameraCaptureManager } from './camera/camera-capture.manager.ts';
import { CaptureError, isCancellation } from './capture.errors.ts';
import {
  FakeStream,
  FakeTrack,
  asStream,
  asTrack,
  deferred,
  installMediaDevices,
  restoreNavigator,
} from './capture.test-utils.ts';
import type { CameraSnapshot, CaptureSnapshot } from './capture.types';
import { ScreenCaptureManager } from './screen/screen-capture.manager.ts';

afterEach(restoreNavigator);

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

  await assert.rejects(pendingCapture, isCancellation);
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

  await assert.rejects(pendingCapture, isCancellation);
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
  await assert.rejects(pendingA, isCancellation);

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
  await assert.rejects(pendingA, isCancellation);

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
      error instanceof CaptureError &&
      error.code === 'permission-denied' &&
      error.cause instanceof DOMException &&
      error.cause.name === 'NotAllowedError',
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
      error instanceof CaptureError &&
      error.code === 'permission-denied' &&
      error.cause instanceof DOMException &&
      error.cause.name === 'NotAllowedError',
  );

  assert.equal(manager.getState(), 'idle');
});

test('screen capture forwards preset constraints and reports requested/actual settings', async () => {
  let constraints: unknown;
  const track = new FakeTrack();
  track.settings = { width: 1280, height: 720, frameRate: 30 };
  const stream = new FakeStream([track]);

  installMediaDevices({
    getDisplayMedia: async (input) => {
      constraints = input;
      return asStream(stream);
    },
  });

  const manager = new ScreenCaptureManager();
  const requested = { resolution: '720p', frameRate: 24, audio: true } as const;

  await manager.startCapture(requested);

  assert.deepEqual(constraints, {
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 24 },
    },
    audio: true,
  });

  const snapshot = manager.getSnapshot();
  assert.deepEqual(snapshot.requested, requested);
  assert.deepEqual(snapshot.actual, {
    width: 1280,
    height: 720,
    frameRate: 30,
    deviceId: null,
    hasAudio: false,
  });

  manager.stopCapture();

  assert.equal(manager.getSnapshot().requested, null);
  assert.equal(manager.getSnapshot().actual, null);
});

test('camera capture pins a selected device and reports actual audio and settings', async () => {
  let constraints: unknown;
  const video = new FakeTrack();
  video.settings = { width: 1920, height: 1080, frameRate: 60, deviceId: 'cam-2' };
  const audio = new FakeTrack();
  const stream = new FakeStream([video], [audio]);

  installMediaDevices({
    getUserMedia: async (input) => {
      constraints = input;
      return asStream(stream);
    },
  });

  const manager = new CameraCaptureManager();
  const requested = {
    resolution: '1080p',
    frameRate: 60,
    audio: true,
    deviceId: 'cam-2',
  } as const;

  await manager.startCapture(requested);

  assert.deepEqual(constraints, {
    video: {
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: 60 },
      deviceId: { exact: 'cam-2' },
    },
    audio: true,
  });

  const snapshot = manager.getSnapshot();
  assert.deepEqual(snapshot.requested, requested);
  assert.equal(snapshot.actual?.deviceId, 'cam-2');
  assert.equal(snapshot.actual?.hasAudio, true);

  manager.stopCapture();

  assert.equal(manager.getSnapshot().actual, null);
});

test('starting a capture while another request is pending is an invalid state', async () => {
  const pendingStream = deferred<MediaStream>();

  installMediaDevices({
    getDisplayMedia: () => pendingStream.promise,
    getUserMedia: () => pendingStream.promise,
  });

  const screenManager = new ScreenCaptureManager();
  const cameraManager = new CameraCaptureManager();

  const pendingScreen = screenManager.startCapture();
  const pendingCamera = cameraManager.startCapture();

  await assert.rejects(
    screenManager.startCapture(),
    (error: unknown) => error instanceof CaptureError && error.code === 'invalid-state',
  );
  await assert.rejects(
    cameraManager.startCapture(),
    (error: unknown) => error instanceof CaptureError && error.code === 'invalid-state',
  );

  pendingScreen.catch(() => {});
  pendingCamera.catch(() => {});
  screenManager.dispose();
  cameraManager.dispose();
});

test('capture reports an unsupported environment as a structured error', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    value: {},
    configurable: true,
  });

  const screenManager = new ScreenCaptureManager();
  const cameraManager = new CameraCaptureManager();

  await assert.rejects(
    screenManager.startCapture(),
    (error: unknown) => error instanceof CaptureError && error.code === 'unsupported',
  );
  await assert.rejects(
    cameraManager.startCapture(),
    (error: unknown) => error instanceof CaptureError && error.code === 'unsupported',
  );
});

test('a current browser AbortError is surfaced, not swallowed as a cancellation', async () => {
  installMediaDevices({
    getDisplayMedia: async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    },
  });

  const manager = new ScreenCaptureManager();

  await assert.rejects(
    manager.startCapture(),
    (error: unknown) =>
      error instanceof CaptureError &&
      error.code === 'aborted' &&
      !isCancellation(error),
  );

  assert.equal(manager.getState(), 'idle');
});
