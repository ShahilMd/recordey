import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WEBCAM_LAYOUT, getPreviewSize, getWebcamBounds, PREVIEW_HEIGHT, PREVIEW_WIDTH } from './scene-renderer.ts';

test('a dragged webcam keeps its relative position across preview and export sizes', () => {
  const layout = { ...DEFAULT_WEBCAM_LAYOUT, offset: { x: 0.25, y: 0.75 } };
  for (const [width, height] of [[640, 360], [1920, 1080]]) {
    const { x, y, margin, travelX, travelY } = getWebcamBounds(width, height, layout);
    assert.equal((x - margin) / travelX, 0.25);
    assert.equal((y - margin) / travelY, 0.75);
  }
});

const screenOf = (videoWidth: number, videoHeight: number) =>
  ({ videoWidth, videoHeight }) as HTMLVideoElement;

test('dragged webcams reach every edge while corner presets keep their inset', () => {
  const width = 1280;
  const height = 720;
  const preset = getWebcamBounds(width, height, DEFAULT_WEBCAM_LAYOUT);
  assert.ok(preset.margin > 0);
  assert.equal(preset.x + preset.overlayWidth, width - preset.margin);
  assert.equal(preset.y + preset.overlayHeight, height - preset.margin);

  const start = getWebcamBounds(width, height, { ...DEFAULT_WEBCAM_LAYOUT, offset: { x: 0, y: 0 } });
  const end = getWebcamBounds(width, height, { ...DEFAULT_WEBCAM_LAYOUT, offset: { x: 1, y: 1 } });
  assert.equal(start.x, 0);
  assert.equal(start.y, 0);
  assert.equal(end.x + end.overlayWidth, width);
  assert.equal(end.y + end.overlayHeight, height);
});

test('a missing screen falls back to the preview ceiling', () => {
  assert.deepEqual(getPreviewSize(null), { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT });
});

test('an oversized share is capped and keeps its aspect ratio', () => {
  assert.deepEqual(getPreviewSize(screenOf(3840, 2160)), {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
  });
  assert.deepEqual(getPreviewSize(screenOf(1080, 1920)), { width: 405, height: PREVIEW_HEIGHT });
});

test('a small share keeps its own pixel size', () => {
  assert.deepEqual(getPreviewSize(screenOf(800, 600)), { width: 800, height: 600 });
});

test('a displayed width sizes the canvas down instead of filling the ceiling', () => {
  assert.deepEqual(getPreviewSize(screenOf(1920, 1080), 640, 1), { width: 640, height: 360 });
  assert.deepEqual(getPreviewSize(screenOf(1920, 1080), 640, 2), {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
  });
});

test('device pixel ratio is capped and nonsense sizes fall back', () => {
  assert.deepEqual(getPreviewSize(screenOf(1920, 1080), 500, 4), { width: 1000, height: 563 });
  assert.deepEqual(getPreviewSize(screenOf(1920, 1080), 0, 1), {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
  });
  assert.deepEqual(getPreviewSize(screenOf(1920, 1080), 500, Number.NaN), {
    width: 500,
    height: 281,
  });
});
