import { useEffect, useRef, useState } from 'react';
import { drawSceneFrame, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../core/composition/scene-renderer';
import { ScreenPreview } from './screen-preview';

interface CompositePreviewProps {
  screenStream: MediaStream;
  cameraStream: MediaStream;
}

function createVideoSource(stream: MediaStream): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  return video;
}

export function CompositePreview({ screenStream, cameraStream }: CompositePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) {
      // Defer the state update so it follows the same path as a playback failure.
      let active = true;
      queueMicrotask(() => { if (active) setFailed(true); });
      return () => { active = false; };
    }

    const screen = createVideoSource(screenStream);
    const camera = createVideoSource(cameraStream);
    let active = true;
    let frameId = 0;

    const draw = () => {
      drawSceneFrame(context, screen, camera);
      frameId = requestAnimationFrame(draw);
    };

    void Promise.all([screen.play(), camera.play()]).then(
      () => { if (active) draw(); },
      () => { if (active) setFailed(true); },
    );

    return () => {
      active = false;
      cancelAnimationFrame(frameId);
      for (const video of [screen, camera]) {
        video.pause();
        video.srcObject = null;
      }
    };
  }, [screenStream, cameraStream]);

  if (failed) {
    return <ScreenPreview stream={screenStream} />;
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={PREVIEW_WIDTH}
        height={PREVIEW_HEIGHT}
        className="videoPreview"
        role="img"
        aria-label="Screen preview with a webcam overlay"
      />
    </div>
  );
}
