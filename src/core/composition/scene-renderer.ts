import {
  DEFAULT_BACKGROUND_SETTINGS,
  type BackgroundSettings,
  type SceneBackground,
} from './scene-background.ts';

export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;

/** Higher than 2x only adds pixels the eye cannot see and the GPU still has to fill. */
const MAX_PREVIEW_DPR = 2;

export function getSceneSize(
  screen: HTMLVideoElement | null,
): { width: number; height: number } {
  return {
    width: screen?.videoWidth || PREVIEW_WIDTH,
    height: screen?.videoHeight || PREVIEW_HEIGHT,
  };
}

/**
 * The pixel size a preview canvas should actually have. `PREVIEW_*` is a
 * ceiling, not a fallback: a 2560x1440 share composited into an 800px-wide
 * preview costs the main thread five times the pixels for no visible
 * difference - and that thread is shared with the recording loop, which is the
 * one that must not stutter.
 *
 * The canvas is sized to the box it is displayed in (times the device pixel
 * ratio, capped) instead of always rendering the full ceiling. The aspect ratio
 * of the scene is preserved so the layout maths downstream is unchanged.
 */
export function getPreviewSize(
  screen: HTMLVideoElement | null,
  cssWidth?: number,
  devicePixelRatio = 1,
): { width: number; height: number } {
  const { width, height } = getSceneSize(screen);
  const scale = Math.min(1, PREVIEW_WIDTH / width, PREVIEW_HEIGHT / height);
  const maxWidth = Math.max(1, Math.round(width * scale));
  const maxHeight = Math.max(1, Math.round(height * scale));

  if (!cssWidth || !Number.isFinite(cssWidth) || cssWidth <= 0) {
    return { width: maxWidth, height: maxHeight };
  }

  const dpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? Math.min(MAX_PREVIEW_DPR, devicePixelRatio)
      : 1;
  const targetWidth = Math.min(maxWidth, Math.max(1, Math.round(cssWidth * dpr)));
  const targetHeight = Math.min(
    maxHeight,
    Math.max(1, Math.round(targetWidth * (height / width))),
  );

  return { width: targetWidth, height: targetHeight };
}

export interface WebcamLayout {
  shape: 'circle' | 'square' | 'wide';
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  offset?: { x: number; y: number };
  size: number;
  label: string;
}

export const DEFAULT_WEBCAM_LAYOUT: WebcamLayout = {
  shape: 'circle',
  position: 'bottom-right',
  size: 22,
  label: '',
};

export function createVideoSource(stream: MediaStream): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  return video;
}

function hasFrame(video: HTMLVideoElement): boolean {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
    video.videoWidth > 0 && video.videoHeight > 0;
}

interface BackgroundLayer {
  canvas: HTMLCanvasElement;
  /** Scratch canvas for blurred images, reused across redraws. */
  scratch: HTMLCanvasElement;
  width: number;
  height: number;
  hasScreen: boolean;
  kind: SceneBackground['kind'];
  preset: Extract<SceneBackground, { kind: 'gradient' }>['preset'] | null;
  color: string | null;
  image: HTMLImageElement | null;
  blur: number;
}

/**
 * Paint `image` so it covers `width x height`, blurred by `blur` percent of the
 * short edge.
 *
 * The blur is rendered from an oversized scratch canvas whose border is filled
 * by repeating the image's outermost pixels. That gives the blur real colour to
 * sample at the frame edges. Scaling the image itself up to cover the padded
 * canvas - the obvious shortcut - would zoom the background as the blur grows,
 * so the cover scale depends only on the frame size.
 */
function drawImageBackground(
  paint: CanvasRenderingContext2D,
  image: HTMLImageElement,
  blur: number,
  width: number,
  height: number,
  scratch: HTMLCanvasElement,
): void {
  const imgW = image.naturalWidth;
  const imgH = image.naturalHeight;
  const scale = Math.max(width / imgW, height / imgH);
  const scaledW = imgW * scale;
  const scaledH = imgH * scale;
  const coverX = (width - scaledW) / 2;
  const coverY = (height - scaledH) / 2;

  const radius = Math.min(width, height) * 0.045 * blur / 100;
  if (radius <= 0) {
    paint.drawImage(image, coverX, coverY, scaledW, scaledH);
    return;
  }

  const edge = Math.ceil(radius * 3);
  scratch.width = width + 2 * edge;
  scratch.height = height + 2 * edge;
  const bleed = scratch.getContext('2d');
  if (!bleed) {
    paint.drawImage(image, coverX, coverY, scaledW, scaledH);
    return;
  }

  // Where the cover image lands on the padded canvas: the visible frame starts
  // at (edge, edge), and the image sits where it sits in an unpadded cover fit.
  const left = edge + coverX;
  const top = edge + coverY;
  const right = left + scaledW;
  const bottom = top + scaledH;
  const padLeft = Math.max(0, left);
  const padTop = Math.max(0, top);
  const padRight = Math.max(0, scratch.width - right);
  const padBottom = Math.max(0, scratch.height - bottom);

  bleed.drawImage(image, left, top, scaledW, scaledH);

  // Repeat the outermost pixel row/column into the padding so the blur has
  // real colour to sample at the frame edges instead of transparent pixels.
  const lastX = imgW - 1;
  const lastY = imgH - 1;
  if (padLeft > 0) bleed.drawImage(image, 0, 0, 1, imgH, 0, top, padLeft, scaledH);
  if (padRight > 0) bleed.drawImage(image, lastX, 0, 1, imgH, right, top, padRight, scaledH);
  if (padTop > 0) bleed.drawImage(image, 0, 0, imgW, 1, left, 0, scaledW, padTop);
  if (padBottom > 0) bleed.drawImage(image, 0, lastY, imgW, 1, left, bottom, scaledW, padBottom);
  if (padLeft > 0 && padTop > 0) bleed.drawImage(image, 0, 0, 1, 1, 0, 0, padLeft, padTop);
  if (padRight > 0 && padTop > 0) bleed.drawImage(image, lastX, 0, 1, 1, right, 0, padRight, padTop);
  if (padLeft > 0 && padBottom > 0) bleed.drawImage(image, 0, lastY, 1, 1, 0, bottom, padLeft, padBottom);
  if (padRight > 0 && padBottom > 0) bleed.drawImage(image, lastX, lastY, 1, 1, right, bottom, padRight, padBottom);

  // Blur the padded strip while drawing it back over the visible frame. The
  // visible area sits `edge` away from the scratch edges, so the blur never
  // samples past the padding.
  paint.save();
  paint.filter = `blur(${radius}px)`;
  paint.drawImage(scratch, -edge, -edge);
  paint.restore();
}

/**
 * The static part of the scene (base fill, gradient or blurred image) never
 * changes between video frames, so it is painted once into an offscreen canvas
 * and blitted with a single drawImage per frame. Keyed by context so the
 * preview and the recording compositor keep one layer each.
 */
const backgroundLayers = new WeakMap<CanvasRenderingContext2D, BackgroundLayer>();

function paintBackground(
  context: CanvasRenderingContext2D,
  settings: BackgroundSettings,
  hasScreen: boolean,
): BackgroundLayer | null {
  const { width, height } = context.canvas;
  const { background, blur } = settings;
  const kind = background.kind;
  const preset = kind === 'gradient' ? background.preset : null;
  const color = kind === 'color' ? background.color : null;
  const image = kind === 'image' ? background.image : null;

  const cached = backgroundLayers.get(context);
  if (
    cached &&
    cached.width === width &&
    cached.height === height &&
    cached.hasScreen === hasScreen &&
    cached.kind === kind &&
    cached.preset === preset &&
    cached.color === color &&
    cached.image === image &&
    cached.blur === blur
  ) {
    return cached;
  }

  const canvas = cached?.canvas ?? document.createElement('canvas');
  const scratch = cached?.scratch ?? document.createElement('canvas');

  // Assigning the size resets the buffer and the 2D state.
  canvas.width = width;
  canvas.height = height;

  const paint = canvas.getContext('2d', { alpha: false });
  if (!paint) return null;

  paint.fillStyle = hasScreen ? '#000' : '#202537';
  if (kind === 'gradient' && preset) {
    const gradient = paint.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, preset.from);
    gradient.addColorStop(1, preset.to);
    paint.fillStyle = gradient;
  } else if (kind === 'color' && color) {
    paint.fillStyle = color;
  }
  paint.fillRect(0, 0, width, height);

  if (image) drawImageBackground(paint, image, blur, width, height, scratch);

  const layer: BackgroundLayer = {
    canvas,
    scratch,
    width,
    height,
    hasScreen,
    kind,
    preset,
    color,
    image,
    blur,
  };
  backgroundLayers.set(context, layer);
  return layer;
}

function drawBackground(
  context: CanvasRenderingContext2D,
  settings: BackgroundSettings,
  hasScreen: boolean,
): void {
  const layer = paintBackground(context, settings, hasScreen);
  if (layer) context.drawImage(layer.canvas, 0, 0);
}

interface LabelMetrics {
  key: string;
  width: number;
}

const labelMetrics = new WeakMap<CanvasRenderingContext2D, LabelMetrics>();

export function getWebcamBounds(width: number, height: number, layout: WebcamLayout) {
  const presetMargin = Math.round(Math.min(width, height) * 0.036);
  const overlayWidth = Math.round(Math.min(width * layout.size / 100, height - presetMargin * 2));
  const overlayHeight = layout.shape === 'wide' ? Math.round(overlayWidth * 9 / 16) : overlayWidth;
  const margin = layout.offset ? 0 : presetMargin;
  const travelX = Math.max(0, width - overlayWidth - margin * 2);
  const travelY = Math.max(0, height - overlayHeight - margin * 2);
  const relativeX = layout.offset?.x ?? (layout.position.endsWith('left') ? 0 : 1);
  const relativeY = layout.offset?.y ?? (layout.position.startsWith('top') ? 0 : 1);

  return {
    margin, travelX, travelY, overlayWidth, overlayHeight,
    x: margin + relativeX * travelX,
    y: margin + relativeY * travelY,
  };
}

export function drawSceneFrame(
  context: CanvasRenderingContext2D,
  screen: HTMLVideoElement | null,
  camera?: HTMLVideoElement,
  layout = DEFAULT_WEBCAM_LAYOUT,
  settings = DEFAULT_BACKGROUND_SETTINGS,
): void {
  const { width, height } = context.canvas;
  const screenFrame = screen && hasFrame(screen) ? screen : null;
  const framed = settings.background.kind !== 'none';
  const size = framed ? Math.min(settings.screenSize, 100) : 100;
  // If a shared window changes aspect ratio mid-recording, use neutral padding
  // at 100% so the fixed output canvas can still show the whole window.
  const backdrop = screenFrame && size === 100 ? DEFAULT_BACKGROUND_SETTINGS : settings;
  drawBackground(context, backdrop, Boolean(screen));

  if (screenFrame) {
    const widthRatio = width / screenFrame.videoWidth;
    const heightRatio = height / screenFrame.videoHeight;
    const scale = Math.min(widthRatio, heightRatio) * size / 100;
    const screenWidth = screenFrame.videoWidth * scale;
    const screenHeight = screenFrame.videoHeight * scale;
    const x = (width - screenWidth) / 2;
    const y = (height - screenHeight) / 2;
    const roundCorners = framed && size < 100;
    if (roundCorners) {
      context.save();
      context.beginPath();
      const radius = Math.min(screenWidth, screenHeight) * Math.min(0.025, (100 - size) * 0.0025);
      context.roundRect(x, y, screenWidth, screenHeight, radius);
      context.clip();
    }
    context.drawImage(screenFrame, x, y, screenWidth, screenHeight);
    if (roundCorners) context.restore();
  }

  if (camera) drawWebcamOverlay(context, camera, layout);
}

export function drawWebcamOverlay(
  context: CanvasRenderingContext2D,
  camera: HTMLVideoElement,
  layout: WebcamLayout,
): boolean {
  if (!hasFrame(camera)) return false;
  const { width, height } = context.canvas;

  const { x, y, overlayWidth, overlayHeight } = getWebcamBounds(width, height, layout);
  if (overlayWidth <= 0) return false;
  const radius = layout.shape === 'circle' ? overlayWidth / 2 : overlayHeight * 0.17;

  // Crop from the center of the camera frame to fill the overlay without stretching.
  const scale = Math.max(overlayWidth / camera.videoWidth, overlayHeight / camera.videoHeight);
  const cropWidth = overlayWidth / scale;
  const cropHeight = overlayHeight / scale;
  context.save();
  context.beginPath();
  context.roundRect(x, y, overlayWidth, overlayHeight, radius);
  context.clip();
  context.drawImage(
    camera,
    (camera.videoWidth - cropWidth) / 2,
    (camera.videoHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    x,
    y,
    overlayWidth,
    overlayHeight,
  );
  context.restore();
  context.strokeStyle = '#fff';
  context.lineWidth = Math.max(2, overlayWidth * 0.012);
  context.stroke();

  const label = layout.label.trim();
  if (!label) return true;

  const fontSize = Math.max(10, Math.round(overlayWidth * 0.08));
  const labelHeight = Math.round(fontSize * 1.6);
  context.font = `600 ${fontSize}px system-ui, sans-serif`;
  // Measuring text is a layout query, so remember the measurement until the
  // label, size or overlay width changes instead of asking every frame.
  const metricsKey = `${label}\u0000${fontSize}\u0000${overlayWidth}`;
  let metrics = labelMetrics.get(context);
  if (metrics?.key !== metricsKey) {
    metrics = {
      key: metricsKey,
      width: Math.min(context.measureText(label).width + fontSize, overlayWidth),
    };
    labelMetrics.set(context, metrics);
  }
  const labelWidth = metrics.width;
  const labelX = x + (overlayWidth - labelWidth) / 2;
  const labelY = y + overlayHeight - labelHeight;
  context.fillStyle = '#161525';
  context.beginPath();
  context.roundRect(labelX, labelY, labelWidth, labelHeight, labelHeight / 2);
  context.fill();
  context.fillStyle = '#fff';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, x + overlayWidth / 2, labelY + labelHeight / 2, labelWidth - fontSize * 0.5);
  return true;
}
