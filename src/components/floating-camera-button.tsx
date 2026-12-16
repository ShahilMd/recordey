import { useEffect, useRef, useState } from 'react';
import { Button } from './motion/button/base';

interface FloatingCameraButtonProps {
  cameraStream: MediaStream;
}

export function FloatingCameraButton({ cameraStream }: FloatingCameraButtonProps) {
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const [floating, setFloating] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canFloat =
    typeof document !== 'undefined' &&
    document.pictureInPictureEnabled &&
    typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function';

  useEffect(() => {
    const video = cameraVideoRef.current;
    if (!video) return;

    const handleEnter = () => setFloating(true);
    const handleLeave = () => setFloating(false);

    video.srcObject = cameraStream;
    video.addEventListener('enterpictureinpicture', handleEnter);
    video.addEventListener('leavepictureinpicture', handleLeave);

    return () => {
      video.removeEventListener('enterpictureinpicture', handleEnter);
      video.removeEventListener('leavepictureinpicture', handleLeave);
      if (document.pictureInPictureElement === video) {
        void document.exitPictureInPicture().catch(() => {});
      }
      video.srcObject = null;
    };
  }, [cameraStream]);

  const toggleFloatingPreview = async () => {
    const video = cameraVideoRef.current;
    if (!video || !canFloat || pending) return;

    setError(null);
    setPending(true);
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
          setError('Wait for the camera preview to load and try again.');
          return;
        }

        await video.requestPictureInPicture();
        // The camera can stop while the browser is opening the window.
        if (video.srcObject !== cameraStream && document.pictureInPictureElement === video) {
          await document.exitPictureInPicture();
        }
      }
    } catch {
      if (video.srcObject === cameraStream) {
        setError('Could not change the floating camera preview. Try again from this tab.');
      }
    } finally {
      setPending(false);
    }
  };

  if (!canFloat) return null;

  const label = floating ? 'Close floating camera preview' : 'Open floating camera preview';
  return (
    <div className="floating-camera-action">
      <video ref={cameraVideoRef} autoPlay muted playsInline className="visually-hidden" aria-hidden="true" />
      <Button variant="ghost" size="icon" className="studio-button icon-button" onClick={toggleFloatingPreview}
        aria-label={label} title={label} disabled={pending}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
          strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2" /><rect x="12" y="11" width="9" height="8" rx="1.5" />
        </svg>
      </Button>
      {error && <p className="capture-error" role="alert">{error}</p>}
    </div>
  );
}
