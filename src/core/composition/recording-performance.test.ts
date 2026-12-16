import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFrameTiming, getRecordingSize } from './recording-performance.ts';

const balanced = { resolution: '1080p', frameRate: 30 } as const;

test('balanced output fits large shares into the preset and keeps smaller shares native', () => {
  assert.deepEqual(getRecordingSize(3840, 2160, balanced), { width: 1920, height: 1080 });
  assert.deepEqual(getRecordingSize(2160, 3840, balanced), { width: 1080, height: 1920 });
  assert.deepEqual(getRecordingSize(800, 600, balanced), { width: 800, height: 600 });
});

test('frame timing tracks stalls and excludes gaps across a pause', () => {
  const timing = createFrameTiming(30);
  timing.sample(0, true);
  timing.sample(33, true);
  timing.sample(100, true);
  timing.sample(200, false);
  timing.sample(1000, true);
  assert.deepEqual(timing.snapshot(), { frames: 4, averageGap: 50, longestGap: 67, lateGaps: 1 });
});
