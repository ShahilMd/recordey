import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { asStream, deferred, FakeStream, FakeTrack, installMediaDevices, restoreNavigator } from '../capture.test-utils.ts';
import { isCancellation } from '../capture.errors.ts';
import { MicrophoneCaptureManager } from './microphone-capture.manager.ts';

afterEach(restoreNavigator);

test('microphone requests audio only and clears its state when the track ends', async () => {
  const track = new FakeTrack();
  const stream = asStream(new FakeStream([], [track]));
  installMediaDevices({
    getUserMedia: async (constraints) => {
      assert.deepEqual(constraints, { audio: true, video: false });
      return stream;
    },
  });

  const manager = new MicrophoneCaptureManager();
  await manager.startCapture();
  assert.deepEqual(manager.getSnapshot(), { state: 'capturing', stream });
  track.endExternally();
  assert.deepEqual(manager.getSnapshot(), { state: 'idle', stream: null });
});

test('cancelling a microphone request releases a stream granted later', async () => {
  const request = deferred<MediaStream>();
  const track = new FakeTrack();
  installMediaDevices({ getUserMedia: () => request.promise });

  const manager = new MicrophoneCaptureManager();
  const pending = manager.startCapture();
  assert.equal(manager.getSnapshot().state, 'requesting');
  manager.stopCapture();
  request.resolve(asStream(new FakeStream([], [track])));

  await assert.rejects(pending, isCancellation);
  assert.equal(track.stopCalls, 1);
  assert.deepEqual(manager.getSnapshot(), { state: 'idle', stream: null });
});
