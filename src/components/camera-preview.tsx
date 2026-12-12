import { useEffect, useRef } from 'react';

interface CameraPreviewProps {
  cameraStream: MediaStream | null;
}

export function CameraPreview({ cameraStream }: CameraPreviewProps) {
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = cameraVideoRef.current;

    if (video) {
      video.srcObject = cameraStream;
    }

    return () => {
      if (video) video.srcObject = null;
    };
  }, [cameraStream]);

  return (
    <div>
      <video
        ref={cameraVideoRef}
        autoPlay
        muted
        playsInline
        className="cameraPreview"
        aria-label="Camera preview"
      />
    </div>
  );
}
