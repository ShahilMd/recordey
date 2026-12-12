import { useEffect, useSyncExternalStore, useState } from 'react';
import './App.css';
import { CameraPreview } from './components/camera-preview';
import { ScreenPreview } from './components/screen-preview';
import { CameraCaptureManager } from './core/capture/camera/camera-capture.manager';
import { ScreenCaptureManager } from './core/capture/screen/screen-capture.manager';

const isCancellation = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

function App() {
  const [screenManager] = useState(() => new ScreenCaptureManager());
  const [cameraManager] = useState(() => new CameraCaptureManager());

  const screen = useSyncExternalStore(screenManager.subscribe, screenManager.getSnapshot);
  const camera = useSyncExternalStore(cameraManager.subscribe, cameraManager.getSnapshot);

  const [screenError, setScreenError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraPermission, setCameraPermission] = useState<
    PermissionState | 'checking' | 'unsupported'
  >('checking');

  const handleStartCapture = async () => {
    setScreenError(null);

    try {
      await screenManager.startCapture();
    } catch (error) {
      if (isCancellation(error)) return;

      setScreenError(
        error instanceof Error ? error.message : 'Failed to start screen capture.',
      );
    }
  };

  const handleStopCapture = () => {
    setScreenError(null);
    screenManager.stopCapture();
  };

  const handleStartCamera = async () => {
    setCameraError(null);

    try {
      await cameraManager.startCapture();
    } catch (error) {
      if (isCancellation(error)) return;

      setCameraError(
        error instanceof Error ? error.message : 'Failed to start camera capture.',
      );
    }
  };

  const handleStopCamera = () => {
    setCameraError(null);
    cameraManager.stopCapture();
  };

  // The managers own the media lifecycle; unmounting releases every track,
  // invalidates pending permission requests and removes track listeners.
  useEffect(() => {
    return () => {
      screenManager.dispose();
      cameraManager.dispose();
    };
  }, [screenManager, cameraManager]);

  useEffect(() => {
    let active = true;
    let permissionStatus: PermissionStatus | undefined;

    const handlePermissionChange = () => {
      if (permissionStatus) setCameraPermission(permissionStatus.state);
    };

    const watchCameraPermission = async () => {
      if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
        setCameraPermission('unsupported');
        return;
      }

      try {
        permissionStatus = await navigator.permissions.query({ name: 'camera' });
        if (!active) return;

        setCameraPermission(permissionStatus.state);
        permissionStatus.addEventListener('change', handlePermissionChange);
      } catch {
        if (active) setCameraPermission('unsupported');
      }
    };

    void watchCameraPermission();

    return () => {
      active = false;
      permissionStatus?.removeEventListener('change', handlePermissionChange);
    };
  }, []);

  const previewLayout = screen.stream && camera.stream ? 'split' : 'single';

  return (
    <main className="capture-test">
      <h1>Screen Recorder</h1>
      <p>Screen Capture Manager test</p>

      <p role="status">
        Capture status: <strong>{screen.state}</strong>
      </p>
      <p role="status">
        Camera status: <strong>{camera.state}</strong>
      </p>
      <p role="status">
        Camera health: <strong>{camera.health}</strong>
      </p>
      <p role="status">
        Camera permission: <strong>{cameraPermission}</strong>
      </p>

      <div className="capture-actions">
        <button
          type="button"
          onClick={handleStartCapture}
          disabled={screen.state !== 'idle'}
        >
          {screen.state === 'requesting' ? 'Waiting for permission…' : 'Share Screen'}
        </button>

        <button
          type="button"
          onClick={handleStopCapture}
          disabled={screen.state === 'idle'}
        >
          {screen.state === 'requesting' ? 'Cancel' : 'Stop Capture'}
        </button>

        <button
          type="button"
          onClick={handleStartCamera}
          disabled={camera.state !== 'idle' || cameraPermission == "denied"}
        >
          {camera.state === 'requesting' ? 'Waiting for camera permission…' : 'Enable Camera'}
        </button>

        <button
          type="button"
          onClick={handleStopCamera}
          disabled={camera.state === 'idle'}
        >
          {camera.state === 'requesting' ? 'Cancel' : 'Stop Camera'}
        </button>
      </div>

      {screenError && (
        <p role="alert" className="capture-error">
          {screenError}
        </p>
      )}

      <div className="preview" data-layout={previewLayout}>
        {screen.stream && <ScreenPreview stream={screen.stream} />}
        {camera.stream && <CameraPreview cameraStream={camera.stream} />}
      </div>

      {cameraError && (
        <p role="alert" className="capture-error">
          {cameraError}
        </p>
      )}
    </main>
  );
}

export default App;
