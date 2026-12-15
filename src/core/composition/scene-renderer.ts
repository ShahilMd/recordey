export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;

function hasFrame(video: HTMLVideoElement): boolean {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
    video.videoWidth > 0 && video.videoHeight > 0;
}

export function drawSceneFrame(
  context: CanvasRenderingContext2D,
  screen: HTMLVideoElement,
  camera: HTMLVideoElement,
): void {
  const { width, height } = context.canvas;
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);

  if (hasFrame(screen)) {
    const scale = Math.min(width / screen.videoWidth, height / screen.videoHeight);
    const screenWidth = screen.videoWidth * scale;
    const screenHeight = screen.videoHeight * scale;
    context.drawImage(screen, (width - screenWidth) / 2, (height - screenHeight) / 2,
      screenWidth, screenHeight);
  }

  if (!hasFrame(camera)) return;

  const overlayWidth = Math.round(width * 0.24);
  const overlayHeight = Math.round(overlayWidth * 9 / 16);
  const margin = Math.round(width * 0.02);
  const x = width - overlayWidth - margin;
  const y = height - overlayHeight - margin;

  // Crop from the center of the camera frame to fill the overlay without stretching.
  const scale = Math.max(overlayWidth / camera.videoWidth, overlayHeight / camera.videoHeight);
  const cropWidth = overlayWidth / scale;
  const cropHeight = overlayHeight / scale;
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
  context.strokeStyle = '#fff';
  context.lineWidth = 2;
  context.strokeRect(x, y, overlayWidth, overlayHeight);
}
