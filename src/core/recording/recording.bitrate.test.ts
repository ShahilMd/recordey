import assert from 'node:assert/strict';
import { test } from 'node:test';
import { videoBitrateFor } from './recording.bitrate.ts';

test('the bitrate scales with pixels per second, not with the frame size alone', () => {
  const hd = videoBitrateFor(1280, 720, 30);
  const fullHd = videoBitrateFor(1920, 1080, 30);
  const quadHd = videoBitrateFor(2560, 1440, 30);

  assert.ok(hd && fullHd && quadHd);
  assert.ok(fullHd > hd);
  assert.ok(quadHd > fullHd);
});

test('a higher frame rate buys more bits at the same size', () => {
  assert.ok(
    (videoBitrateFor(1920, 1080, 60) ?? 0) > (videoBitrateFor(1920, 1080, 30) ?? 0),
  );
});

test('a 1080p30 recording lands well above the browser default', () => {
  const bitrate = videoBitrateFor(1920, 1080, 30);

  // Chrome encodes 2.5 Mbps when asked for no bitrate at all, which is the
  // budget that made a moving webcam inset smear.
  assert.ok(bitrate !== undefined, 'a known size must produce a bitrate');
  assert.ok(bitrate > 5_000_000, `expected a usable bitrate, got ${bitrate}`);
});

test('the result stays inside the supported range', () => {
  assert.equal(videoBitrateFor(160, 120, 24), 1_500_000);
  assert.equal(videoBitrateFor(7680, 4320, 60), 20_000_000);
});

test('an unknown size leaves the choice to the browser', () => {
  for (const [width, height] of [
    [undefined, undefined],
    [null, 1080],
    [1920, null],
    [0, 1080],
    [-1920, 1080],
    [Number.NaN, 1080],
    [Number.POSITIVE_INFINITY, 1080],
  ] as const) {
    assert.equal(videoBitrateFor(width, height, 30), undefined, `${width}x${height}`);
  }
});

test('a missing or nonsense frame rate falls back to display rate', () => {
  const known = videoBitrateFor(1920, 1080, 30);

  assert.equal(videoBitrateFor(1920, 1080, undefined), known);
  assert.equal(videoBitrateFor(1920, 1080, 0), known);
  assert.equal(videoBitrateFor(1920, 1080, Number.NaN), known);
});
