import { useEffect, useRef, useState } from 'react';
import { createVideoSource, drawSceneFrame, getPreviewSize, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../core/composition/scene-renderer';
import type { WebcamLayout } from '../core/composition/scene-renderer';
import type { BackgroundSettings } from '../core/composition/scene-background';
import { ScreenPreview } from './screen-preview';

interface CompositePreviewProps {
  screenStream: MediaStream | null;
  cameraStream: MediaStream | null;
  layout: WebcamLayout;
  background: BackgroundSettings;
}

export function CompositePreview({ screenStream, cameraStream, layout, background }: CompositePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scene = useRef({ layout, background });
  useEffect(() => {
    scene.current = { layout, background };
    if (!screenStream && !cameraStream) {
      const context = canvasRef.current?.getContext('2d');
      if (context) drawSceneFrame(context, null, undefined, layout, background);
    }
  }, [layout, background, screenStream, cameraStream]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!screenStream && !cameraStream) return;
    const context = canvasRef.current?.getContext('2d');
    if (!context) {
      // Defer the state update so it follows the same path as a playback failure.
      let active = true;
      queueMicrotask(() => { if (active) setFailed(true); });
      return () => { active = false; };
    }

    const screen = screenStream ? createVideoSource(screenStream) : null;
    const camera = cameraStream ? createVideoSource(cameraStream) : undefined;
    let active = true;
    let frameId = 0;

    const draw = () => {
      const { layout, background } = scene.current;
      const { width, height } = getPreviewSize(screen);
      if (context.canvas.width !== width) context.canvas.width = width;
      if (context.canvas.height !== height) context.canvas.height = height;
      drawSceneFrame(context, screen, camera, layout, background);
      frameId = requestAnimationFrame(draw);
    };

    void Promise.all([screen?.play(), camera?.play()]).then(
      () => { if (active) draw(); },
      () => { if (active) setFailed(true); },
    );

    return () => {
      active = false;
      cancelAnimationFrame(frameId);
      for (const video of [screen, camera]) {
        if (!video) continue;
        video.pause();
        video.srcObject = null;
      }
    };
  }, [screenStream, cameraStream]);

  if (failed) {
    return screenStream ? <ScreenPreview stream={screenStream} /> : null;
  }

  return (
    <canvas
      ref={canvasRef}
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
      className="videoPreview compositePreview"
      role="img"
      aria-label="Recording scene preview"
    />
  );
}
