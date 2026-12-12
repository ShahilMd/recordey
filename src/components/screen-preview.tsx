import { useEffect, useRef } from 'react';

interface ScreenPreviewProps {
  stream: MediaStream;
}

export function ScreenPreview({ stream }: ScreenPreviewProps) {
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = screenVideoRef.current;

    if (video) {
      video.srcObject = stream;
    }

    return () => {
      if (video) video.srcObject = null;
    };
  }, [stream]);

  return (
    <div>
      <video
        ref={screenVideoRef}
        autoPlay
        muted
        playsInline
        className="videoPreview"
        aria-label="Screen share preview"
      />
    </div>
  );
}
