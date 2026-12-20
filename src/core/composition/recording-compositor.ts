import { createFrameTiming, getRecordingSize, type CompositionOptions, type RecordingDiagnostics } from './recording-performance.ts';
import { RecordingError } from '../recording/recording.errors.ts';
import type { WebcamLayout } from './scene-renderer.ts';
import type { BackgroundSettings } from './scene-background.ts';
import { createVideoSource, drawSceneFrame, getSceneSize } from './scene-renderer.ts';

export async function startRecordingCompositor(
  screenStream: MediaStream,
  cameraStream?: MediaStream | null,
  layout?: WebcamLayout,
  background?: BackgroundSettings,
  options?: CompositionOptions,
): Promise<{ stream: MediaStream; release: () => void; getDiagnostics: () => RecordingDiagnostics }> {
  const screenTrack = screenStream.getVideoTracks().find((track) => track.readyState === 'live');
  const cameraTrack = cameraStream?.getVideoTracks().find((track) => track.readyState === 'live');
  if (!screenTrack || (cameraStream && !cameraTrack)) {
    throw new RecordingError('no-live-track', 'A selected video source is no longer active.');
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || typeof canvas.captureStream !== 'function') {
    throw new RecordingError('unsupported', 'This browser cannot record the composed scene.');
  }

  const screen = createVideoSource(new MediaStream([screenTrack]));
  const camera = cameraTrack ? createVideoSource(new MediaStream([cameraTrack])) : undefined;
  let output: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const release = () => {
    clearTimeout(timer);
    output?.getTracks().forEach((track) => track.stop());
    output = undefined;
    for (const video of [screen, camera]) {
      if (!video) continue;
      video.pause();
      video.srcObject = null;
    }
  };

  // End playback setup promptly if the browser revokes either source.
  const detachSource = (event: Event) => {
    const video = event.target === screenTrack ? screen : camera;
    if (video) video.srcObject = null;
  };

  screenTrack.addEventListener('ended', detachSource);
  cameraTrack?.addEventListener('ended', detachSource);
  try {
    await Promise.all([screen.play(), camera?.play()]);

    const { frameRate } = screenTrack.getSettings();
    const limit = options?.quality.frameRate;
    const fps = Math.min(frameRate && frameRate > 0 ? frameRate : (limit ?? 30), limit ?? Infinity);
    const source = getSceneSize(screen);
    const { width, height } = getRecordingSize(source.width, source.height, options?.quality);
    const timing = createFrameTiming(fps);
    canvas.width = width;
    canvas.height = height;

    const manualCapture = typeof globalThis.CanvasCaptureMediaStreamTrack?.prototype.requestFrame === 'function';
    output = canvas.captureStream(manualCapture ? 0 : fps);
    const outputTrack = output.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    if (!outputTrack) {
      throw new RecordingError('no-live-track', 'The recording canvas did not provide a video track.');
    }

    const draw = () => {
      drawSceneFrame(context, screen, cameraTrack?.readyState === 'live' ? camera : undefined, layout, background);
      if (manualCapture) outputTrack.requestFrame();
      timing.sample(performance.now(), options?.isRecording() ?? true);
    };

    draw();

    // A plain setInterval queues draws when one runs long, and the backlog then
    // lands as a burst of duplicate frames. Keep an absolute deadline instead:
    // a slow draw skips the slots it missed rather than paying them back, so the
    // cadence stays smooth. The loop is independent of the preview's frames.
    const interval = 1000 / fps;
    let nextAt = performance.now() + interval;
    const tick = () => {
      draw();
      const now = performance.now();
      nextAt += interval;
      if (nextAt < now) nextAt = now + interval;
      timer = setTimeout(tick, nextAt - now);
    };
    timer = setTimeout(tick, interval);

    return { stream: output, release, getDiagnostics: () => ({ width, height, targetFps: fps, ...timing.snapshot() }) };
  } catch (error) {
    release();
    throw new RecordingError('recorder-error', 'Could not start recording the composed scene.', { cause: error });
  } finally {
    screenTrack.removeEventListener('ended', detachSource);
    cameraTrack?.removeEventListener('ended', detachSource);
  }
}
