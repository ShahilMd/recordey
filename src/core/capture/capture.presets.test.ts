import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_CAMERA_CONFIG,
  DEFAULT_SCREEN_CONFIG,
  FRAME_RATE_OPTIONS,
  RESOLUTION_OPTIONS,
  RESOLUTION_PRESETS,
  toVideoConstraints,
} from './capture.presets.ts';

test('resolution presets describe common capture sizes', () => {
  assert.deepEqual(RESOLUTION_PRESETS, {
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
    '1440p': { width: 2560, height: 1440 },
  });

  assert.deepEqual(RESOLUTION_OPTIONS, ['720p', '1080p', '1440p']);
  assert.deepEqual(FRAME_RATE_OPTIONS, [24, 30, 60]);
});

test('every preset maps to ideal size and frame rate constraints', () => {
  for (const resolution of RESOLUTION_OPTIONS) {
    for (const frameRate of FRAME_RATE_OPTIONS) {
      const size = RESOLUTION_PRESETS[resolution];

      assert.deepEqual(toVideoConstraints({ resolution, frameRate }), {
        width: { ideal: size.width },
        height: { ideal: size.height },
        frameRate: { ideal: frameRate },
      });
    }
  }
});

test('a device id is requested exactly, and only when provided', () => {
  assert.deepEqual(toVideoConstraints(DEFAULT_CAMERA_CONFIG, 'cam-1'), {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 },
    deviceId: { exact: 'cam-1' },
  });

  assert.equal(
    'deviceId' in toVideoConstraints(DEFAULT_CAMERA_CONFIG, null),
    false,
    'no deviceId means the browser default is acceptable',
  );
});

test('balanced defaults use 1080p30 for screen and 720p30 for camera', () => {
  assert.deepEqual(DEFAULT_SCREEN_CONFIG, {
    resolution: '1080p',
    frameRate: 30,
    audio: false,
  });

  assert.deepEqual(DEFAULT_CAMERA_CONFIG, {
    resolution: '720p',
    frameRate: 30,
    audio: false,
    deviceId: null,
  });
});
