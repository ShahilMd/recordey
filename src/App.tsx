import { AnimatedToastStack, useAnimatedToastStack } from './components/motion/animated-toast-stack';
import { ThemeToggle } from './components/motion/theme-toggle';
import { lazy, Suspense, useCallback, useEffect, useRef, useSyncExternalStore, useState, type Ref } from 'react';
import './App.css';
import { CaptureSettings } from './components/capture-settings';
import { BackgroundSettings } from './components/background-settings';
import { CompositePreview } from './components/composite-preview';
import { useMicrophoneActivity } from './components/use-microphone-activity';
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
import { CameraCaptureManager } from './core/capture/camera/camera-capture.manager';
import { getCaptureErrorMessage, isCancellation } from './core/capture/capture.errors';
import type { RecordingDiagnostics } from './core/composition/recording-performance';
import { DEFAULT_CAMERA_CONFIG, DEFAULT_SCREEN_CONFIG } from './core/capture/capture.presets';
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

const RecordingPlayback = lazy(async () => {
  const { RecordingPlayback } = await import('./components/recording-playback');
  return { default: RecordingPlayback };
});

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

function StudioIcon({ name, off = false, wavesRef }: {
  name: keyof typeof studioIcons;
  off?: boolean;
  wavesRef?: Ref<SVGGElement>;
}) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {studioIcons[name]}
      {wavesRef && (
        <g ref={wavesRef} className="microphone-waves">
          <path d="M6 5a5 5 0 0 0 0 6m12-6a5 5 0 0 1 0 6" />
          <path d="M3 3a8 8 0 0 0 0 10m18-10a8 8 0 0 1 0 10" />
        </g>
      )}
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
  const micActivity = useMicrophoneActivity(microphone.stream);
  const devices = useSyncExternalStore(deviceManager.subscribe, deviceManager.getSnapshot);
  const recording = useSyncExternalStore(
    recordingEngine.subscribe,
    recordingEngine.getSnapshot,
  );

  const [screenConfig, setScreenConfig] = useState<ScreenCaptureConfig>(DEFAULT_SCREEN_CONFIG);
  const [cameraConfig, setCameraConfig] = useState<ScreenCaptureConfig>(DEFAULT_CAMERA_CONFIG);
  const [lastRecordingDetails, setLastRecordingDetails] = useState<{
    screen: ActualCaptureSettings | null;
    camera: ActualCaptureSettings | null;
    composition?: RecordingDiagnostics;
  } | null>(null);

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
      micActivity.stop();
      return;
    }

    const releaseActivity = micActivity.prepare();
    try {
      await microphoneManager.startCapture();
    } catch (error) {
      releaseActivity?.();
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
      input = await prepareRecordingInput(stream, microphone.stream, camera.stream, webcamLayout.getSnapshot(), background, {
        quality: screenConfig,
        isRecording: () => recordingEngine.getSnapshot().state === 'recording',
      });
      // The capture may have ended while recording inputs were being prepared.
      if (screenManager.getStream() !== stream) return;

      const { getDiagnostics, release } = input;
      recordingEngine.start(input.stream, () => {
        const status = recordingEngine.getSnapshot().state;
        if (status === 'recording' || status === 'paused' || status === 'finalizing') {
          setLastRecordingDetails({
            screen: screen.actual,
            camera: camera.actual,
            composition: getDiagnostics?.(),
          });
        }
        release();
      }, stream);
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
          <h1>Make your screen recordings look great.</h1>
          <p>Choose a tab, window, or screen. Add your camera and mic if you need them.</p>
        </div>
        <div className="studio-workspace">
          <section className="studio-stage" aria-label="Recording preview">
            {!showFinishedRecording && (
              <div className="live-stage">
                <div className="preview">
                  <CompositePreview key={screen.stream?.id ?? 'idle'} screenStream={screen.stream}
                      cameraStream={camera.stream} layoutStore={webcamLayout} background={background} throttled={isRecordingActive}
                      layoutEditable={!preparingRecording && !isRecordingBusy} />
                  {!screen.stream && (
                    <div className="preview-placeholder">
                      <StudioIcon name="screen" />
                      <p>{screen.state === 'requesting' ? 'Choose what to share in your browser' : 'Screen preview'}</p>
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
                  <StudioIcon name="microphone" off={!microphone.stream} wavesRef={micActivity.wavesRef} />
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
                    <StudioIcon name="screen" />{isRecordingBusy ? 'Saving…' : 'Share screen'}
                  </Button>
                )}
              </div>
            </div>
            {camera.state === 'requesting' && <p role="status" className="stage-feedback">Allow camera access to continue.</p>}
            <p role="status" className="visually-hidden">
              {microphone.state === 'requesting' ? 'Allow microphone access to continue.' : ''}
            </p>
            {cameraPermission === 'denied' && (
              <p className="stage-feedback">Allow camera access in your browser settings.</p>
            )}
            {!support.camera && <p className="stage-feedback">Camera and microphone are unavailable in this browser.</p>}

            {recording.blob && (
              <div className="finished-stage">
                {showFinishedRecording ? <h2>Recording ready</h2> : <h2>Recording playback</h2>}
                <Suspense fallback={<p role="status">Loading playback…</p>}>
                  <RecordingPlayback blob={recording.blob} mimeType={recording.mimeType} />
                </Suspense>
                {showFinishedRecording && (
                  <Button variant="ghost" className="studio-button" onClick={handleStartCapture}
                    disabled={!support.screen || isRecordingBusy}>
                    Share screen again
                  </Button>
                )}
              </div>
            )}

            {!support.secureContext && (
              <p role="alert" className="capture-error">Use HTTPS or localhost to record.</p>
            )}
            {support.secureContext && !support.screen && (
              <p className="stage-feedback">Screen sharing is unavailable in this browser.</p>
            )}
            {screen.requested?.audio && screen.actual && !screen.actual.hasAudio && (
              <p role="status" className="stage-feedback">
                No shared audio. Share again and turn on audio in the browser picker if available.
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
                  <Button variant="outline"
                    disabled={screen.state !== 'idle' || camera.state !== 'idle' || isRecordingBusy}
                    onClick={() => {
                      setScreenConfig((current) => ({ ...DEFAULT_SCREEN_CONFIG, audio: current.audio }));
                      setCameraConfig((current) => ({ ...DEFAULT_CAMERA_CONFIG, audio: current.audio }));
                    }}>
                    Use balanced settings
                  </Button>
                  <p className="capture-hint">Screen 1080p · Camera 720p · 30 FPS</p>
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

                {(screen.requested || camera.requested || (recording.blob && lastRecordingDetails)) && (
                  <details className="rail-section capture-details">
                    <summary>Capture details</summary>
                    {recording.blob && lastRecordingDetails && (
                      <div>
                        <h3>Last recording</h3>
                        <p>Screen source {formatActual(lastRecordingDetails.screen)}</p>
                        {lastRecordingDetails.camera && <p>Camera source {formatActual(lastRecordingDetails.camera)}</p>}
                        {recording.mimeType && <p>Format {recording.mimeType}</p>}
                        {lastRecordingDetails.composition ? (
                          <>
                            <p>Canvas {lastRecordingDetails.composition.width} × {lastRecordingDetails.composition.height}
                              {' / '}{Math.round(lastRecordingDetails.composition.targetFps)} FPS target</p>
                            <p>Canvas draws {lastRecordingDetails.composition.frames}</p>
                            {lastRecordingDetails.composition.averageGap !== null && (
                              <p>Draw interval {Math.round(lastRecordingDetails.composition.averageGap)} ms average,
                                {' '}{Math.round(lastRecordingDetails.composition.longestGap ?? 0)} ms longest</p>
                            )}
                            <p>Late draw intervals {lastRecordingDetails.composition.lateGaps}</p>
                          </>
                        ) : <p>Direct screen capture</p>}
                      </div>
                    )}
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
