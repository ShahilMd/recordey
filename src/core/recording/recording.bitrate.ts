/**
 * `MediaRecorder` has no idea what it is encoding. Ask for no bitrate and
 * Chrome gives video 2.5 Mbps whatever the frame size - enough for a static
 * desktop, nowhere near enough for a moving webcam inset. The screen area
 * survives at that budget because it barely changes between frames; the face
 * in the corner is the only part that has to spend bits, so it is the part
 * that turns into a smear, then into jerky updates. Budget by pixels instead.
 */

/**
 * Bits per pixel per frame. Screen content is highly redundant and looks clean
 * well under this; the headroom is for the parts of a scene that are not.
 */
const BITS_PER_PIXEL = 0.1;

const MIN_BITS_PER_SECOND = 1_500_000;
const MAX_BITS_PER_SECOND = 20_000_000;

/** Assume display-rate capture when the track will not say. */
const FALLBACK_FRAME_RATE = 30;

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * A video bitrate for one output size, or `undefined` when the size is unknown
 * and the browser's own default is the only honest choice left.
 */
export function videoBitrateFor(
  width: number | null | undefined,
  height: number | null | undefined,
  frameRate: number | null | undefined,
): number | undefined {
  if (!isPositive(width) || !isPositive(height)) {
    return undefined;
  }

  const fps = isPositive(frameRate) ? frameRate : FALLBACK_FRAME_RATE;
  const target = width * height * fps * BITS_PER_PIXEL;
  const clamped = Math.min(MAX_BITS_PER_SECOND, Math.max(MIN_BITS_PER_SECOND, target));

  // Whole kilobits: a bitrate needs no more precision than that, and round
  // numbers are easier to read back from the snapshot during debugging.
  return Math.round(clamped / 1000) * 1000;
}
