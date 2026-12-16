import { useEffect, useRef } from 'react';
import { recordingExtension } from '../core/recording/recording.mime';
import { ButtonLink } from './motion/button/base';

interface RecordingPlaybackProps {
  blob: Blob;
  mimeType: string | null;
}

export function RecordingPlayback({ blob, mimeType }: RecordingPlaybackProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);

  // The object URL is an external resource: create it in the effect, point
  // the DOM at it, and revoke it on cleanup. Keeping the URL out of React
  // state also makes the component safe under StrictMode's double effects.
  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    const video = videoRef.current;
    const link = linkRef.current;

    if (video) {
      video.src = objectUrl;
    }

    if (link) {
      link.href = objectUrl;
    }

    return () => {
      URL.revokeObjectURL(objectUrl);
      video?.removeAttribute('src');
    };
  }, [blob]);

  const fileName = `screen-recording.${recordingExtension(mimeType)}`;

  return (
    <div className="recording-result">
      <video ref={videoRef} className="recording-playback" aria-label="Recorded video" controls playsInline />
      <ButtonLink ref={linkRef} variant="ghost" className="recording-download" download={fileName}>
        Download recording
      </ButtonLink>
    </div>
  );
}
