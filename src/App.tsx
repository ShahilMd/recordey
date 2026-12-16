import { AnimatedToastStack, useAnimatedToastStack } from './components/motion/animated-toast-stack';
import { ThemeToggle } from './components/motion/theme-toggle';
import { useCallback, useEffect, useRef, useSyncExternalStore, useState } from 'react';
import './App.css';
import { CaptureSettings } from './components/capture-settings';
import { BackgroundSettings } from './components/background-settings';
import { CompositePreview } from './components/composite-preview';
import { MicrophoneLevel } from './components/microphone-level';
import { Button } from './components/motion/button/base';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/motion/tabs';
import { WebcamSettings } from './components/webcam-settings';
import { createWebcamLayoutStore } from './core/composition/webcam-layout-store';
import { DEFAULT_BACKGROUND_SETTINGS, type BackgroundSettings as BackgroundSettingsValue } from './core/composition/scene-background';
import {
  readBackgrounds,
  readStoredChoice,
  restoreBackground,
  writeBackgrounds,
  writeStoredChoice,
  type StoredBackground,
} from './core/composition/background-library';
import { MicrophoneCaptureManager } from './core/capture/microphone/microphone-capture.manager';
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
    ? `${config.resolution} / ${config.frameRate} FPS / Audio ${config.audio ? 'on' : 'off'}`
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

  return `${size} / ${frameRate} / Audio ${actual.hasAudio ? 'on' : 'off'}`;
};

const studioIcons = {
  screen: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4" /></>,
  camera: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
  microphone: <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v4" /></>,
  audio: <><path d="M3 9h4l5-4v14l-5-4H3Zm13 0a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" /></>,
};

function StudioIcon({ name, off = false }: { name: keyof typeof studioIcons; off?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {studioIcons[name]}
      {off && <path d="M3 3 21 21" />}
    </svg>
  );
}

function App() {
  const [screenManager] = useState(() => new ScreenCaptureManager());
  const [cameraManager] = useState(() => new CameraCaptureManager());
  const [microphoneManager] = useState(() => new MicrophoneCaptureManager());
  const [deviceManager] = useState(() => new CameraDeviceManager());
  const [recordingEngine] = useState(() => new RecordingEngine());

  const screen = useSyncExternalStore(screenManager.subscribe, screenManager.getSnapshot);
  const camera = useSyncExternalStore(cameraManager.subscribe, cameraManager.getSnapshot);
  const microphone = useSyncExternalStore(microphoneManager.subscribe, microphoneManager.getSnapshot);
  const devices = useSyncExternalStore(deviceManager.subscribe, deviceManager.getSnapshot);
  const recording = useSyncExternalStore(
    recordingEngine.subscribe,
    recordingEngine.getSnapshot,
  );

  const [screenConfig, setScreenConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);
  const [cameraConfig, setCameraConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);

  const [webcamLayout] = useState(createWebcamLayoutStore);
  const [background, setBackground] = useState(DEFAULT_BACKGROUND_SETTINGS);
  // The uploaded library is read once, then kept in step by every add/remove.
  // Reads are cheap and synchronous, so the swatches are right on first paint.
  const [backgroundImages, setBackgroundImages] = useState<StoredBackground[]>(readBackgrounds);
  const restoredImages = useRef(backgroundImages);
  const backgroundTouched = useRef(false);
  const [preparingRecording, setPreparingRecording] = useState(false);
  const preparingRecordingRef = useRef(false);
  const [cameraPermission, setCameraPermission] = useState<
    PermissionState | 'checking' | 'unsupported'
  >('checking');

  const support = detectCaptureSupport();
  const isRecordingActive = recording.state === 'recording' || recording.state === 'paused';
  const isRecordingBusy = isRecordingActive || recording.state === 'finalizing';

  // Restore the background the user left behind. Everything except an image can
  // be rebuilt synchronously; an image has to decode first, so the default is
  // what the first paint shows.
  useEffect(() => {
    const choice = readStoredChoice();

    if (!choice) return;

    let cancelled = false;

    void restoreBackground(choice, restoredImages.current).then((restored) => {
      // A click that lands while the image decodes wins: the restore is a head
      // start, not something to fight the user over.
      if (cancelled || !restored || backgroundTouched.current) return;
      setBackground((current) => ({ ...current, background: restored }));
    });

    return () => { cancelled = true; };
  }, []);

  const applyBackground = (next: BackgroundSettingsValue) => {
    backgroundTouched.current = true;
    setBackground(next);
    // Written here rather than in an effect: an effect would also fire on the
    // first render and overwrite the stored choice with the untouched default.
    writeStoredChoice(next.background);
  };

  const applyBackgroundImages = (images: StoredBackground[]): boolean => {
    setBackgroundImages(images);
    return writeBackgrounds(images);
  };

  const { toasts, showToast, dismissToast, pause, resume } = useAnimatedToastStack({ limit: 5 });

  const notifyError = useCallback((message: string) => {
    showToast({ title: message, status: 'error', duration: 6500 });
  }, [showToast]);

  const engineError = recording.error;
  useEffect(() => {
    if (engineError) notifyError(engineError.message);
  }, [engineError, notifyError]);

  const reportRecordingError = (error: unknown) => {
    if (recordingEngine.getSnapshot().error !== error) notifyError(getRecordingErrorMessage(error));
  };

  const handleStartCapture = async () => {

    try {
      await screenManager.startCapture(screenConfig);
    } catch (error) {
      if (isCancellation(error)) return;

      notifyError(getCaptureErrorMessage(error));
    }
  };

  const handleStopCapture = async () => {
    const stream = screenManager.getStream();

    // Finalize before the tracks disappear. track.stop() does not fire
    // "ended" and MediaRecorder auto-stop is not guaranteed afterwards.
    if (isRecordingBusy) {
      try {
        await recordingEngine.stop();
      } catch (error) {
        reportRecordingError(error);
      }
    }

    if (screenManager.getStream() === stream) screenManager.stopCapture();
  };

  const handleStartCamera = async () => {

    try {
      await cameraManager.startCapture({
        ...cameraConfig,
        deviceId: devices.selectedDeviceId,
      });

      // Labels are only exposed after permission is granted.
      void deviceManager.refresh();
    } catch (error) {
      if (isCancellation(error)) return;

      notifyError(getCaptureErrorMessage(error));
    }
  };

  const handleStopCamera = () => {
    cameraManager.stopCapture();
  };

  const handleToggleMicrophone = async () => {
    if (microphone.state !== 'idle') {
      microphoneManager.stopCapture();
      return;
    }

    try {
      await microphoneManager.startCapture();
    } catch (error) {
      if (!isCancellation(error)) notifyError(getCaptureErrorMessage(error));
    }
  };

  const handleStartRecording = async () => {
    const stream = screen.stream;

    if (!stream || preparingRecordingRef.current) {
      return;
    }

    preparingRecordingRef.current = true;
    setPreparingRecording(true);
    let input: Awaited<ReturnType<typeof prepareRecordingInput>> | undefined;

    try {
      input = await prepareRecordingInput(stream, microphone.stream, camera.stream, webcamLayout.getSnapshot(), background);
      // The capture may have ended while recording inputs were being prepared.
      if (screenManager.getStream() !== stream) return;

      recordingEngine.start(input.stream, input.release, stream);
      input = undefined; // The recording engine now releases these resources.
    } catch (error) {
      if (screenManager.getStream() === stream) {
        reportRecordingError(error);
      }
    } finally {
      input?.release();
      preparingRecordingRef.current = false;
      setPreparingRecording(false);
    }
  };

  const handleStopRecording = async () => {
    const stream = screenManager.getStream();

    try {
      await recordingEngine.stop();
    } catch (error) {
      reportRecordingError(error);
    } finally {
      // Stop Recording also ends screen sharing, but only after the final
      // chunk has been flushed into the file.
      if (screenManager.getStream() === stream) screenManager.stopCapture();
    }
  };

  const handleToggleRecordingPause = () => {
    try {
      if (recording.state === 'paused') {
        recordingEngine.resume();
      } else {
        recordingEngine.pause();
      }
    } catch (error) {
      reportRecordingError(error);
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
      microphoneManager.dispose();
      deviceManager.dispose();
    };
  }, [screenManager, cameraManager, microphoneManager, deviceManager, recordingEngine]);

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

  const sessionStatus = {
    idle: screen.stream ? 'Ready to record' : null,
    recording: 'Recording',
    paused: 'Paused',
    finalizing: 'Saving recording',
    completed: 'Recording ready',
  }[recording.state];
  const showFinishedRecording = Boolean(recording.blob) && screen.state === 'idle';

  return (
    <>
      <AnimatedToastStack toasts={toasts} onDismiss={dismissToast} onPause={pause} onResume={resume} fixed />
      <header className="studio-header">
        <span className="studio-brand">
          <img src={`${import.meta.env.BASE_URL}recorder.svg`} alt="" width={32} height={32} />
          ScreenPulse
        </span>
        <div className="studio-header-actions">
          {sessionStatus && <p className="session-status" data-state={recording.state} role="status">{sessionStatus}</p>}
          <ThemeToggle variant="circle-blur" start="top-right"
            className="size-9 rounded-md border border-border bg-background hover:bg-accent"
            iconClassName="size-4" />
        </div>
      </header>

      <main className="studio">
        <div className="studio-intro">
          <h1>Record your screen</h1>
          <p>Set up your camera and sound, then choose what to share.</p>
        </div>
        <div className="studio-workspace">
          <section className="studio-stage" aria-label="Recording preview">
            {!showFinishedRecording && (
              <div className="live-stage">
                <div className="preview">
                  {camera.stream || background.background.kind !== 'none' ? (
                    <CompositePreview key={`${screen.stream?.id ?? ''}/${camera.stream?.id ?? ''}`} screenStream={screen.stream}
                      cameraStream={camera.stream} layoutStore={webcamLayout} background={background} throttled={isRecordingActive}
                      layoutEditable={!preparingRecording && !isRecordingBusy} />
                  ) : screen.stream ? <ScreenPreview stream={screen.stream} /> : null}
                  {!screen.stream && (
                    <div className="preview-placeholder">
                      <StudioIcon name="screen" />
                      <p>{screen.state === 'requesting' ? 'Choose a source in your browser' : 'Your shared screen appears here'}</p>
                    </div>
                  )}
                </div>

              </div>
            )}

            <div className="preview-controls">
              <div className="device-actions" role="group" aria-label="Camera and microphone">
                <Button variant="ghost" size="icon" className="studio-button icon-button" aria-label="Camera"
                  aria-pressed={Boolean(camera.stream)} aria-busy={camera.state === 'requesting'}
                  title={camera.state === 'requesting' ? 'Cancel camera request' : camera.stream ? 'Turn camera off' : 'Turn camera on'}
                  disabled={preparingRecording ||
                    (camera.state === 'idle' && (isRecordingBusy || cameraPermission === 'denied' || !support.camera))}
                  onClick={camera.state === 'idle' ? handleStartCamera : handleStopCamera}>
                  <StudioIcon name="camera" off={!camera.stream} />
                </Button>
                <Button variant="ghost" size="icon" className="studio-button icon-button" aria-label="Microphone"
                  aria-pressed={Boolean(microphone.stream)} aria-busy={microphone.state === 'requesting'}
                  title={microphone.state === 'requesting' ? 'Cancel microphone request' : microphone.stream ? 'Turn microphone off' : 'Turn microphone on'}
                  disabled={preparingRecording || isRecordingBusy || !support.camera}
                  onClick={handleToggleMicrophone}>
                  <StudioIcon name="microphone" off={!microphone.stream} />
                </Button>
              </div>
              <div className="capture-actions">
                {screen.stream ? (
                  <>
                    {isRecordingActive ? (
                      <>
                        <Button variant="ghost" className="studio-button stop" onClick={handleStopRecording}>
                          <i className="stop-mark" aria-hidden="true" /> Stop recording
                        </Button>
                        <Button variant="ghost" className="studio-button" onClick={handleToggleRecordingPause}>
                          {recording.state === 'paused' ? 'Resume' : 'Pause'}
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" className="studio-button primary" onClick={handleStartRecording}
                          disabled={preparingRecording || isRecordingBusy ||
                            microphone.state === 'requesting' || camera.state === 'requesting'}>
                        <i className="record-mark" aria-hidden="true" />
                        {preparingRecording ? 'Preparing recording…' : isRecordingBusy ? 'Saving…' : 'Start recording'}
                      </Button>
                    )}
                    <Button variant="ghost" className="studio-button" onClick={handleStopCapture}>Stop sharing</Button>
                  </>
                ) : screen.state === 'requesting' ? (
                  <Button variant="ghost" className="studio-button" onClick={handleStopCapture}>Cancel sharing</Button>
                ) : (
                  <Button variant="ghost" className="studio-button primary" onClick={handleStartCapture}
                    disabled={!support.screen || isRecordingBusy}>
                    <StudioIcon name="screen" />{isRecordingBusy ? 'Saving…' : 'Share your screen'}
                  </Button>
                )}
              </div>
            </div>
            {camera.state === 'requesting' && <p role="status" className="stage-feedback">Waiting for camera permission.</p>}
            {microphone.state === 'requesting' && <p role="status" className="stage-feedback">Waiting for microphone permission.</p>}
            {cameraPermission === 'denied' && (
              <p className="stage-feedback">Allow camera access in your browser settings.</p>
            )}
            {!support.camera && <p className="stage-feedback">Camera and microphone are unavailable in this browser.</p>}
            {microphone.stream && <MicrophoneLevel onError={notifyError} key={microphone.stream.id} stream={microphone.stream} />}

            {recording.blob && (
              <div className="finished-stage">
                {showFinishedRecording ? <h2>Recording ready</h2> : <h2>Recording playback</h2>}
                <RecordingPlayback blob={recording.blob} mimeType={recording.mimeType} />
                {showFinishedRecording && (
                  <Button variant="ghost" className="studio-button" onClick={handleStartCapture}
                    disabled={!support.screen || isRecordingBusy}>
                    Choose a screen for the next recording
                  </Button>
                )}
              </div>
            )}

            {!support.secureContext && (
              <p role="alert" className="capture-error">Open this page over HTTPS or localhost to start capture.</p>
            )}
            {support.secureContext && !support.screen && (
              <p className="stage-feedback">Screen sharing is unavailable in this browser.</p>
            )}
            {screen.requested?.audio && screen.actual && !screen.actual.hasAudio && (
              <p role="status" className="stage-feedback">
                The browser provided no shared audio. Share again and enable audio in the picker if available.
              </p>
            )}
          </section>

          <aside className="input-rail" aria-label="Recording setup">
            <Tabs defaultValue="scene" variant="pill" className="rail-tabs">
              <TabsList>
                <TabsTrigger value="scene" className="rail-tab">Scene</TabsTrigger>
                <TabsTrigger value="camera" className="rail-tab">Camera</TabsTrigger>
                <TabsTrigger value="quality" className="rail-tab">Quality</TabsTrigger>
              </TabsList>

              <TabsContent value="scene" className="rail-panel">
                <BackgroundSettings onError={notifyError} settings={background} disabled={preparingRecording || isRecordingBusy}
                  images={backgroundImages} onImagesChange={applyBackgroundImages}
                  onChange={applyBackground} />
              </TabsContent>

              <TabsContent value="camera" className="rail-panel">
                <WebcamSettings layoutStore={webcamLayout} cameraStream={camera.stream}
                  disabled={preparingRecording || isRecordingBusy} />
              </TabsContent>

              <TabsContent value="quality" className="rail-panel">
                <section className="rail-section quality-section" aria-labelledby="settings-heading">
                  <h2 id="settings-heading">Capture quality</h2>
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
                </section>

                {(screen.requested || camera.requested) && (
                  <details className="rail-section capture-details">
                    <summary>Capture details</summary>
                    {screen.requested && (
                      <div>
                        <h3>Screen</h3>
                        <p>Requested {formatConfig(screen.requested)}</p>
                        <p>Actual {formatActual(screen.actual)}</p>
                      </div>
                    )}
                    {camera.requested && (
                      <div>
                        <h3>Camera</h3>
                        <p>Requested {formatConfig(camera.requested)}</p>
                        <p>Actual {formatActual(camera.actual)}</p>
                        <p>Track status {camera.health}</p>
                      </div>
                    )}
                  </details>
                )}
              </TabsContent>
            </Tabs>
          </aside>
        </div>
      </main>
    </>
  );
}

export default App;
