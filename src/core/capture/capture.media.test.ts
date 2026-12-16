import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasLiveVideoTrack, readActualSettings } from './capture.media.ts';
import { FakeStream, FakeTrack, asStream } from './capture.test-utils.ts';

test('readActualSettings copies the track settings and flags audio', () => {
  const video = new FakeTrack();
  video.settings = { width: 1920, height: 1080, frameRate: 29.97, deviceId: 'cam-1' };

  const audio = new FakeTrack();

  assert.deepEqual(readActualSettings(asStream(new FakeStream([video], [audio]))), {
    width: 1920,
    height: 1080,
    frameRate: 29.97,
    deviceId: 'cam-1',
    hasAudio: true,
  });
});

test('missing, zero and non-finite settings normalize to null', () => {
  const video = new FakeTrack();
  video.settings = {
    width: 0,
    height: undefined,
    frameRate: Number.NaN,
    deviceId: '',
  };

  assert.deepEqual(readActualSettings(asStream(new FakeStream([video]))), {
    width: null,
    height: null,
    frameRate: null,
    deviceId: null,
    hasAudio: false,
  });
});

test('a stream without video tracks reports empty settings', () => {
  assert.deepEqual(readActualSettings(asStream(new FakeStream([]))), {
    width: null,
    height: null,
    frameRate: null,
    deviceId: null,
    hasAudio: false,
  });
});

test('hasLiveVideoTrack only accepts live video tracks', () => {
  const ended = new FakeTrack();
  ended.readyState = 'ended';

  assert.equal(hasLiveVideoTrack(asStream(new FakeStream([]))), false);
  assert.equal(hasLiveVideoTrack(asStream(new FakeStream([ended]))), false);
  assert.equal(hasLiveVideoTrack(asStream(new FakeStream([new FakeTrack()]))), true);
  assert.equal(
    hasLiveVideoTrack(asStream(new FakeStream([ended, new FakeTrack()]))),
    true,
  );
});
