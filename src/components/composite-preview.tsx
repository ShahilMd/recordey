import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { createVideoSource, drawSceneFrame, drawWebcamOverlay, getPreviewSize, getWebcamBounds, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../core/composition/scene-renderer';
import type { WebcamLayout } from '../core/composition/scene-renderer';
import type { WebcamLayoutStore } from '../core/composition/webcam-layout-store';
import type { BackgroundSettings } from '../core/composition/scene-background';
import { ScreenPreview } from './screen-preview';

interface CompositePreviewProps {
  screenStream: MediaStream | null;
  cameraStream: MediaStream | null;
  layoutStore: WebcamLayoutStore;
  background: BackgroundSettings;
  /** While recording, the compositor owns the main thread's frame budget. */
  throttled?: boolean;
  layoutEditable?: boolean;
}

/** Preview redraw rate while a recording is compositing on the same thread. */
const THROTTLED_FPS = 15;

export function CompositePreview({
  screenStream,
  cameraStream,
  layoutStore,
  background,
  throttled = false,
  layoutEditable = false,
}: CompositePreviewProps) {
  const layout = useSyncExternalStore(layoutStore.subscribe, layoutStore.getSnapshot);
  const drag = useRef<{
    id: number;
    offsetX: number;
    offsetY: number;
    layout?: WebcamLayout;
  } | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawCameraRef = useRef<(() => void) | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scene = useRef({ layout, background, throttled });
  const drawNowRef = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    scene.current.layout = layout;
    drawCameraRef.current?.();
  }, [layout]);

  useEffect(() => {
    scene.current.background = background;
    // A static shared screen produces no new video frames, so a settings
    // change has to ask for a redraw itself rather than wait for one.
    drawNowRef.current?.();
  }, [background]);

  useEffect(() => {
    scene.current = { ...scene.current, throttled };
  }, [throttled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) {
      // Defer the state update so it follows the same path as a playback failure.
      let active = true;
      queueMicrotask(() => { if (active) setFailed(true); });
      return () => { active = false; };
    }

    const screen = screenStream ? createVideoSource(screenStream) : null;
    const videos = screen ? [screen] : [];
    let active = true;
    let frameId = 0;
    let drawTimer = 0;
    let fallbackFrameId = 0;
    let lastDrawAt = 0;
    const frameHandles = new Map<HTMLVideoElement, number>();

    const cancelScheduled = () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
      if (drawTimer) {
        clearTimeout(drawTimer);
        drawTimer = 0;
      }
    };

    const render = () => {
      frameId = 0;
      const { layout: currentLayout, background: currentBackground } = scene.current;
      const { width, height } = getPreviewSize(screen, canvas.clientWidth, window.devicePixelRatio || 1);
      const resized = canvas.width !== width || canvas.height !== height;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      drawSceneFrame(context, screen, undefined, currentLayout, currentBackground);
      if (resized) drawCameraRef.current?.();
      lastDrawAt = performance.now();
    };

    const scheduleDraw = (force = false) => {
      if (!active) return;
      if (frameId) return;
      if (drawTimer) {
        if (!force) return;
        // A forced draw (settings change, resize) must not wait out a throttle.
        cancelScheduled();
      }

      if (force || !scene.current.throttled) {
        frameId = requestAnimationFrame(render);
        return;
      }

      const wait = lastDrawAt + 1000 / THROTTLED_FPS - performance.now();
      if (wait <= 0) {
        frameId = requestAnimationFrame(render);
      } else {
        drawTimer = window.setTimeout(() => {
          drawTimer = 0;
          scheduleDraw();
        }, wait);
      }
    };

    drawNowRef.current = () => scheduleDraw(true);

    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => scheduleDraw(true))
      : null;
    observer?.observe(canvas);

    // rAF pauses in a background tab; refresh the frame when it comes back,
    // even if the shared screen is static and produces no new frames.
    const handleVisibility = () => {
      if (!document.hidden) scheduleDraw(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Draw only when a source actually presents a new frame. `render` then
    // coalesces screen and camera callbacks into at most one draw per frame.
    const canObserveFrames = videos.some(
      (video) => typeof video.requestVideoFrameCallback === 'function',
    );
    const watchVideoFrames = () => {
      for (const video of videos) {
        if (typeof video.requestVideoFrameCallback !== 'function') continue;
        const onFrame = () => {
          if (!active) return;
          scheduleDraw();
          frameHandles.set(video, video.requestVideoFrameCallback(onFrame));
        };
        frameHandles.set(video, video.requestVideoFrameCallback(onFrame));
      }
    };

    const start = async () => {
      if (videos.length === 0) {
        // Background-only scene: one draw is the whole frame.
        scheduleDraw(true);
        return;
      }

      try {
        await Promise.all(videos.map((video) => video.play()));
        if (!active) return;

        // First frame without waiting for a new source frame.
        scheduleDraw(true);
        if (canObserveFrames) {
          watchVideoFrames();
        } else {
          // Older browsers without frame callbacks keep the display-rate loop.
          const fallbackLoop = () => {
            if (!active) return;
            scheduleDraw();
            fallbackFrameId = requestAnimationFrame(fallbackLoop);
          };
          fallbackFrameId = requestAnimationFrame(fallbackLoop);
        }
      } catch {
        if (active) setFailed(true);
      }
    };

    void start();

    return () => {
      active = false;
      drawNowRef.current = null;
      cancelScheduled();
      if (fallbackFrameId) cancelAnimationFrame(fallbackFrameId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      for (const [video, handle] of frameHandles) {
        video.cancelVideoFrameCallback(handle);
      }
      frameHandles.clear();
      for (const video of videos) {
        video.pause();
        video.srcObject = null;
      }
    };
  }, [screenStream]);

  useEffect(() => {
    const overlay = cameraCanvasRef.current;
    const base = canvasRef.current;
    const context = overlay?.getContext('2d');
    if (!cameraStream || !overlay || !base || !context) return;

    const camera = createVideoSource(cameraStream);
    let active = true;
    let frame = 0;
    let videoFrame = 0;
    let lastDrawAt = -Infinity;

    const draw = (now: number) => {
      frame = 0;
      if (camera.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      if (overlay.width !== base.width) overlay.width = base.width;
      if (overlay.height !== base.height) overlay.height = base.height;

      context.clearRect(0, 0, overlay.width, overlay.height);
      if (drawWebcamOverlay(context, camera, drag.current?.layout ?? scene.current.layout)) {
        overlay.dataset.visible = 'true';
        lastDrawAt = now;
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    drawCameraRef.current = schedule;

    const observeFrames = typeof camera.requestVideoFrameCallback === 'function';
    const watch = (now: number) => {
      if (!active) return;
      if (!scene.current.throttled || now - lastDrawAt >= 1000 / THROTTLED_FPS) schedule();
      videoFrame = observeFrames ? camera.requestVideoFrameCallback(watch) : requestAnimationFrame(watch);
    };
    void camera.play().then(() => {
      if (active) watch(performance.now());
    }).catch(() => {});

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      if (observeFrames) camera.cancelVideoFrameCallback(videoFrame);
      else cancelAnimationFrame(videoFrame);
      drawCameraRef.current = null;
      drag.current = null;
      base.style.cursor = '';
      overlay.dataset.visible = 'false';
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        context.clearRect(0, 0, overlay.width, overlay.height);
      }
      camera.pause();
      camera.srcObject = null;
    };
  }, [cameraStream]);

  const canDrag = Boolean(cameraStream && layoutEditable);

  const handlePointer = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!canDrag) return;

    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * canvas.width;
    const y = (event.clientY - rect.top) / rect.height * canvas.height;
    const bounds = getWebcamBounds(canvas.width, canvas.height, scene.current.layout);
    const overWebcam = x >= bounds.x && x <= bounds.x + bounds.overlayWidth &&
      y >= bounds.y && y <= bounds.y + bounds.overlayHeight;

    if (event.type === 'pointerdown') {
      if (!overWebcam || event.button !== 0 || drag.current) return;
      drag.current = { id: event.pointerId, offsetX: x - bounds.x, offsetY: y - bounds.y };
      canvas.setPointerCapture(event.pointerId);
    }

    const activeDrag = drag.current;
    canvas.style.cursor = activeDrag ? 'grabbing' : overWebcam ? 'grab' : '';
    if (event.type !== 'pointermove' || activeDrag?.id !== event.pointerId) return;

    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const travelX = canvas.width - bounds.overlayWidth;
    const travelY = canvas.height - bounds.overlayHeight;
    activeDrag.layout = {
      ...scene.current.layout,
      offset: {
        x: travelX > 0 ? clamp((x - activeDrag.offsetX) / travelX) : 0,
        y: travelY > 0 ? clamp((y - activeDrag.offsetY) / travelY) : 0,
      },
    };
    drawCameraRef.current?.();
  };

  if (failed) {
    return screenStream ? <ScreenPreview stream={screenStream} /> : null;
  }

  return (
    <>
    <canvas
      ref={canvasRef}
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
      className="videoPreview compositePreview"
      data-webcam-draggable={canDrag}
      onPointerDown={handlePointer}
      onPointerMove={handlePointer}
      onPointerLeave={(event) => { if (!drag.current) event.currentTarget.style.cursor = ''; }}
      onLostPointerCapture={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        const nextLayout = drag.current.layout;
        if (nextLayout) {
          scene.current.layout = nextLayout;
          layoutStore.setLayout(nextLayout);
        }
        drag.current = null;
        event.currentTarget.style.cursor = '';
      }}
      role="img"
      aria-label="Recording scene preview"
    />
    <canvas ref={cameraCanvasRef} className="webcam-preview-layer" aria-hidden="true"
      onTransitionEnd={(event) => {
        const canvas = event.currentTarget;
        if (event.propertyName === 'opacity' && canvas.dataset.visible === 'false') {
          canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        }
      }} />
    </>
  );
}
