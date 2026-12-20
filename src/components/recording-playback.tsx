import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { recordingExtension } from '../core/recording/recording.mime';
const DownloadButton = lazy(async () => {
  const { DownloadButton } = await import('./motion/download-button');
  return { default: DownloadButton };
});

class DownloadButtonBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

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
      link?.removeAttribute('href');
    };
  }, [blob]);

  const fileName = `screen-recording.${recordingExtension(mimeType)}`;

  const download = () => linkRef.current?.click();
  const fallback = <button type="button" className="studio-button" onClick={download}>Download recording</button>;

  return (
    <div className="recording-result">
      <video ref={videoRef} className="recording-playback" aria-label="Recorded video" controls playsInline />
      <a ref={linkRef} hidden download={fileName} />
      <DownloadButtonBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <DownloadButton
            labels={{ download: 'Download recording', downloaded: 'Download started' }}
            onDownload={download}
          />
        </Suspense>
      </DownloadButtonBoundary>
    </div>
  );
}
