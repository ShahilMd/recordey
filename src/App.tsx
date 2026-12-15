import { useEffect, useRef, useSyncExternalStore, useState } from 'react';
import './App.css';
import { CaptureSettings } from './components/capture-settings';
import { CameraPreview } from './components/camera-preview';
import { CompositePreview } from './components/composite-preview';
import { RecordingPlayback } from './components/recording-playback';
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
import { RecordingEngine } from './core/recording/recording.engine';
import { getRecordingErrorMessage } from './core/recording/recording.errors';
import { prepareRecordingInput } from './core/recording/recording.input';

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
  const [recordingEngine] = useState(() => new RecordingEngine());

  const screen = useSyncExternalStore(screenManager.subscribe, screenManager.getSnapshot);
  const camera = useSyncExternalStore(cameraManager.subscribe, cameraManager.getSnapshot);
  const devices = useSyncExternalStore(deviceManager.subscribe, deviceManager.getSnapshot);
  const recording = useSyncExternalStore(
    recordingEngine.subscribe,
    recordingEngine.getSnapshot,
  );

  const [screenConfig, setScreenConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);
  const [cameraConfig, setCameraConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);

  const [screenError, setScreenError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [includeMicrophone, setIncludeMicrophone] = useState(false);
  const [preparingRecording, setPreparingRecording] = useState(false);
  const preparingRecordingRef = useRef(false);
  const [cameraPermission, setCameraPermission] = useState<
    PermissionState | 'checking' | 'unsupported'
  >('checking');

  const support = detectCaptureSupport();
  const isRecordingActive = recording.state === 'recording' || recording.state === 'paused';
  const isRecordingBusy = isRecordingActive || recording.state === 'finalizing';

  const handleStartCapture = async () => {
    setScreenError(null);

    try {
      await screenManager.startCapture(screenConfig);
    } catch (error) {
      if (isCancellation(error)) return;

      setScreenError(getCaptureErrorMessage(error));
    }
  };

  const handleStopCapture = async () => {
    setScreenError(null);
    const stream = screenManager.getStream();

    // Finalize before the tracks disappear. track.stop() does not fire
    // "ended" and MediaRecorder auto-stop is not guaranteed afterwards.
    if (isRecordingBusy) {
      try {
        await recordingEngine.stop();
      } catch (error) {
        setRecordingError(getRecordingErrorMessage(error));
      }
    }

    if (screenManager.getStream() === stream) screenManager.stopCapture();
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

  const handleStartRecording = async () => {
    const stream = screen.stream;

    if (!stream || preparingRecordingRef.current) {
      return;
    }

    setRecordingError(null);
    preparingRecordingRef.current = true;
    setPreparingRecording(true);
    let input: Awaited<ReturnType<typeof prepareRecordingInput>> | undefined;

    try {
      input = await prepareRecordingInput(stream, includeMicrophone);
      // The capture may have ended while the microphone prompt was open.
      if (screenManager.getStream() !== stream) return;

      recordingEngine.start(input.stream, input.release);
      input = undefined; // The recording engine now releases these resources.
    } catch (error) {
      if (screenManager.getStream() === stream) {
        setRecordingError(getRecordingErrorMessage(error));
      }
    } finally {
      input?.release();
      preparingRecordingRef.current = false;
      setPreparingRecording(false);
    }
  };

  const handleStopRecording = async () => {
    setRecordingError(null);
    const stream = screenManager.getStream();

    try {
      await recordingEngine.stop();
    } catch (error) {
      setRecordingError(getRecordingErrorMessage(error));
    } finally {
      // Stop Recording also ends screen sharing, but only after the final
      // chunk has been flushed into the file.
      if (screenManager.getStream() === stream) screenManager.stopCapture();
    }
  };

  const handleToggleRecordingPause = () => {
    setRecordingError(null);
    try {
      if (recording.state === 'paused') {
        recordingEngine.resume();
      } else {
        recordingEngine.pause();
      }
    } catch (error) {
      setRecordingError(getRecordingErrorMessage(error));
    }
  };

  // The managers own the media lifecycle; unmounting releases every track,
  // invalidates pending permission requests and removes track listeners.
  useEffect(() => {
    void deviceManager.refresh();

    return () => {
      recordingEngine.dispose();
      screenManager.dispose();
      cameraManager.dispose();
      deviceManager.dispose();
    };
  }, [screenManager, cameraManager, deviceManager, recordingEngine]);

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
  const recordingErrorMessage = recordingError ?? recording.error?.message ?? null;

  return (
    <main className="capture-test">
      <h1>Screen Recorder</h1>
      <p>Screen Capture Manager test</p>

      <p role="status">
        Capture status: <strong>{screen.state}</strong>
      </p>
      <p role="status">
        Recording status: <strong>{recording.state}</strong>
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

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={includeMicrophone}
          disabled={preparingRecording || isRecordingBusy || !support.camera}
          onChange={(event) => setIncludeMicrophone(event.target.checked)}
        />
        Include microphone in recording
      </label>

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

        <button
          type="button"
          onClick={handleStartRecording}
          disabled={screen.state !== 'capturing' || preparingRecording || isRecordingBusy}
        >
          {preparingRecording ? 'Preparing audio…' : 'Start Recording'}
        </button>

        <button
          type="button"
          onClick={handleToggleRecordingPause}
          disabled={!isRecordingActive}
        >
          {recording.state === 'paused' ? 'Resume Recording' : 'Pause Recording'}
        </button>

        <button
          type="button"
          onClick={handleStopRecording}
          disabled={!isRecordingActive}
        >
          {recording.state === 'finalizing' ? 'Finalizing…' : 'Stop Recording'}
        </button>
      </div>

      {screenError && (
        <p role="alert" className="capture-error">
          {screenError}
        </p>
      )}

      <div className="preview" data-layout={previewLayout}>
        {screen.stream && (
          camera.stream
            ? <CompositePreview screenStream={screen.stream} cameraStream={camera.stream} />
            : <ScreenPreview stream={screen.stream} />
        )}
        {camera.stream && <CameraPreview cameraStream={camera.stream} />}
      </div>

      {screen.requested && (
        <p role="status" className="capture-summary">
          Screen — requested: {formatConfig(screen.requested)} · actual: {formatActual(screen.actual)}
        </p>
      )}

      {screen.requested?.audio && screen.actual && !screen.actual.hasAudio && (
        <p role="status" className="capture-summary">
          No shared audio was provided. To include it, share again and enable audio in the
          browser picker if the selected source offers it.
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

      {recordingErrorMessage && (
        <p role="alert" className="capture-error">
          {recordingErrorMessage}
        </p>
      )}

      {recording.blob && (
        <RecordingPlayback blob={recording.blob} mimeType={recording.mimeType} />
      )}
    </main>
  );
}

export default App;
