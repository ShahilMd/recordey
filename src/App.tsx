import { useEffect, useSyncExternalStore, useState } from 'react';
import './App.css';
import { CaptureSettings } from './components/capture-settings';
import { CameraPreview } from './components/camera-preview';
import { ScreenPreview } from './components/screen-preview';
import { CameraCaptureManager } from './core/capture/camera/camera-capture.manager';
import { getCaptureErrorMessage, isCancellation } from './core/capture/capture.errors';
import { DEFAULT_SCREEN_CONFIG } from './core/capture/capture.presets';
import { detectCaptureSupport } from './core/capture/capture.support';
import type {
  ActualCaptureSettings,
  ScreenCaptureConfig,
} from './core/capture/capture.types';
import { CameraDeviceManager } from './core/capture/devices/camera-device.manager';
import { ScreenCaptureManager } from './core/capture/screen/screen-capture.manager';

const formatConfig = (config: ScreenCaptureConfig | null): string =>
  config
    ? `${config.resolution} · ${config.frameRate} FPS · Audio ${config.audio ? 'on' : 'off'}`
    : '—';

const formatActual = (actual: ActualCaptureSettings | null): string => {
  if (!actual) {
    return '—';
  }

  const size =
    actual.width !== null && actual.height !== null
      ? `${actual.width} × ${actual.height}`
      : 'size unknown';
  const frameRate =
    actual.frameRate !== null ? `${Math.round(actual.frameRate)} FPS` : 'fps unknown';

  return `${size} · ${frameRate} · Audio ${actual.hasAudio ? 'on' : 'off'}`;
};

function App() {
  const [screenManager] = useState(() => new ScreenCaptureManager());
  const [cameraManager] = useState(() => new CameraCaptureManager());
  const [deviceManager] = useState(() => new CameraDeviceManager());

  const screen = useSyncExternalStore(screenManager.subscribe, screenManager.getSnapshot);
  const camera = useSyncExternalStore(cameraManager.subscribe, cameraManager.getSnapshot);
  const devices = useSyncExternalStore(deviceManager.subscribe, deviceManager.getSnapshot);

  const [screenConfig, setScreenConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);
  const [cameraConfig, setCameraConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);

  const [screenError, setScreenError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraPermission, setCameraPermission] = useState<
    PermissionState | 'checking' | 'unsupported'
  >('checking');

  const support = detectCaptureSupport();

  const handleStartCapture = async () => {
    setScreenError(null);

    try {
      await screenManager.startCapture(screenConfig);
    } catch (error) {
      if (isCancellation(error)) return;

      setScreenError(getCaptureErrorMessage(error));
    }
  };

  const handleStopCapture = () => {
    setScreenError(null);
    screenManager.stopCapture();
  };

  const handleStartCamera = async () => {
    setCameraError(null);

    try {
      await cameraManager.startCapture({
        ...cameraConfig,
        deviceId: devices.selectedDeviceId,
      });

      // Labels are only exposed after permission is granted.
      void deviceManager.refresh();
    } catch (error) {
      if (isCancellation(error)) return;

      setCameraError(getCaptureErrorMessage(error));
    }
  };

  const handleStopCamera = () => {
    setCameraError(null);
    cameraManager.stopCapture();
  };

  // The managers own the media lifecycle; unmounting releases every track,
  // invalidates pending permission requests and removes track listeners.
  useEffect(() => {
    void deviceManager.refresh();

    return () => {
      screenManager.dispose();
      cameraManager.dispose();
      deviceManager.dispose();
    };
  }, [screenManager, cameraManager, deviceManager]);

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

      {!support.secureContext && (
        <p role="alert" className="capture-error">
          Capture requires a secure context (HTTPS or localhost).
        </p>
      )}

      <CaptureSettings
        screenConfig={screenConfig}
        cameraConfig={cameraConfig}
        devices={devices.devices}
        selectedDeviceId={devices.selectedDeviceId}
        screenDisabled={screen.state !== 'idle'}
        cameraDisabled={camera.state !== 'idle'}
        onScreenConfigChange={setScreenConfig}
        onCameraConfigChange={setCameraConfig}
        onSelectDevice={deviceManager.select}
      />

      <div className="capture-actions">
        <button
          type="button"
          onClick={handleStartCapture}
          disabled={screen.state !== 'idle' || !support.screen}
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
          disabled={camera.state !== 'idle' || cameraPermission === 'denied' || !support.camera}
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

      {screen.requested && (
        <p role="status" className="capture-summary">
          Screen — requested: {formatConfig(screen.requested)} · actual: {formatActual(screen.actual)}
        </p>
      )}

      {camera.requested && (
        <p role="status" className="capture-summary">
          Camera — requested: {formatConfig(camera.requested)} · actual: {formatActual(camera.actual)}
        </p>
      )}

      {cameraError && (
        <p role="alert" className="capture-error">
          {cameraError}
        </p>
      )}
    </main>
  );
}

export default App;
