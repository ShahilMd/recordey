import { DEFAULT_BACKGROUND_SETTINGS, type BackgroundSettings } from './scene-background.ts';

export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;

export function getSceneSize(
  screen: HTMLVideoElement | null,
): { width: number; height: number } {
  return {
    width: screen?.videoWidth || PREVIEW_WIDTH,
    height: screen?.videoHeight || PREVIEW_HEIGHT,
  };
}

/**
 * The size a preview canvas should actually be. `PREVIEW_*` is a ceiling, not a
 * fallback: a 2560x1440 share composited into an 800px-wide preview costs the
 * main thread five times the pixels for no visible difference - and that thread
 * is shared with the recording loop, which is the one that must not stutter.
 * The aspect ratio is preserved, so the layout maths downstream is unchanged.
 */
export function getPreviewSize(
  screen: HTMLVideoElement | null,
): { width: number; height: number } {
  const { width, height } = getSceneSize(screen);
  const scale = Math.min(1, PREVIEW_WIDTH / width, PREVIEW_HEIGHT / height);

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface WebcamLayout {
  shape: 'circle' | 'square' | 'wide';
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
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

const imageLayers = new WeakMap<CanvasRenderingContext2D, {
  image: HTMLImageElement;
  blur: number;
  canvas: HTMLCanvasElement;
}>();

function drawImageBackground(context: CanvasRenderingContext2D, image: HTMLImageElement, blur: number): void {
  const { width, height } = context.canvas;
  let layer = imageLayers.get(context);
  if (layer?.image !== image || layer.blur !== blur || layer.canvas.width !== width || layer.canvas.height !== height) {
    const canvas = layer?.canvas ?? document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const paint = canvas.getContext('2d');
    if (!paint) return;

    const radius = Math.min(width, height) * 0.045 * blur / 100;
    const edge = Math.ceil(radius * 3);
    const scale = Math.max((width + 2 * edge) / image.naturalWidth, (height + 2 * edge) / image.naturalHeight);
    const imageWidth = image.naturalWidth * scale;
    const imageHeight = image.naturalHeight * scale;
    if (radius > 0) paint.filter = `blur(${radius}px)`;
    paint.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    layer = { canvas, image, blur };
    imageLayers.set(context, layer);
  }
  context.drawImage(layer.canvas, 0, 0);
}

function drawBackground(
  context: CanvasRenderingContext2D,
  settings: BackgroundSettings,
  hasScreen: boolean,
): void {
  const { width, height } = context.canvas;
  const { background, blur } = settings;
  context.fillStyle = hasScreen ? '#000' : '#202537';
  if (background.kind === 'gradient') {
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, background.preset.from);
    gradient.addColorStop(1, background.preset.to);
    context.fillStyle = gradient;
  } else if (background.kind === 'color') {
    context.fillStyle = background.color;
  }
  context.fillRect(0, 0, width, height);

  if (background.kind === 'image') drawImageBackground(context, background.image, blur);
  else imageLayers.delete(context);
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

  if (!camera || !hasFrame(camera)) return;

  const margin = Math.round(Math.min(width, height) * 0.036);
  const overlayWidth = Math.round(Math.min(width * layout.size / 100, height - margin * 2));
  if (overlayWidth <= 0) return;
  const overlayHeight = layout.shape === 'wide' ? Math.round(overlayWidth * 9 / 16) : overlayWidth;
  const x = layout.position.endsWith('left') ? margin : width - overlayWidth - margin;
  const y = layout.position.startsWith('top') ? margin : height - overlayHeight - margin;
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
  if (!label) return;

  const fontSize = Math.max(10, Math.round(overlayWidth * 0.08));
  const labelHeight = Math.round(fontSize * 1.6);
  context.font = `600 ${fontSize}px system-ui, sans-serif`;
  const labelWidth = Math.min(context.measureText(label).width + fontSize, overlayWidth);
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
}
