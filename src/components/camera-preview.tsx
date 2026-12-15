import { useEffect, useRef, useState } from 'react';

interface CameraPreviewProps {
  cameraStream: MediaStream;
}

export function CameraPreview({ cameraStream }: CameraPreviewProps) {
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

  return (
    <div className="camera-preview-panel">
      <video
        ref={cameraVideoRef}
        autoPlay
        muted
        playsInline
        className="cameraPreview"
        aria-label="Camera preview"
      />
      <div className="camera-preview-controls">
        {canFloat ? (
          <button
            type="button"
            onClick={toggleFloatingPreview}
            disabled={pending}
          >
            {floating ? 'Close Floating Camera' : 'Float Camera Preview'}
          </button>
        ) : (
          <p>Floating camera preview is unavailable in this browser.</p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
