import {
  FRAME_RATE_OPTIONS,
  RESOLUTION_LABELS,
  RESOLUTION_OPTIONS,
} from '../core/capture/capture.presets';
import type { ScreenCaptureConfig } from '../core/capture/capture.types';
import type { CameraDevice } from '../core/capture/devices/camera-device.manager';

interface VideoSettingsFieldsProps {
  idPrefix: string;
  config: ScreenCaptureConfig;
  audioLabel: string;
  onChange: (config: ScreenCaptureConfig) => void;
}

function VideoSettingsFields({
  idPrefix,
  config,
  audioLabel,
  onChange,
}: VideoSettingsFieldsProps) {
  return (
    <>
      <label>
        Resolution
        <select
          id={`${idPrefix}-resolution`}
          value={config.resolution}
          onChange={(event) =>
            onChange({
              ...config,
              resolution: event.target.value as ScreenCaptureConfig['resolution'],
            })
          }
        >
          {RESOLUTION_OPTIONS.map((preset) => (
            <option key={preset} value={preset}>
              {RESOLUTION_LABELS[preset]}
            </option>
          ))}
        </select>
      </label>

      <label>
        Frame rate
        <select
          id={`${idPrefix}-frame-rate`}
          value={config.frameRate}
          onChange={(event) =>
            onChange({
              ...config,
              frameRate: Number(event.target.value) as ScreenCaptureConfig['frameRate'],
            })
          }
        >
          {FRAME_RATE_OPTIONS.map((rate) => (
            <option key={rate} value={rate}>
              {rate} FPS
            </option>
          ))}
        </select>
      </label>

      <label className="checkbox-row">
        <input
          id={`${idPrefix}-audio`}
          type="checkbox"
          checked={config.audio}
          onChange={(event) => onChange({ ...config, audio: event.target.checked })}
        />
        {audioLabel}
      </label>
    </>
  );
}

export interface CaptureSettingsProps {
  screenConfig: ScreenCaptureConfig;
  cameraConfig: ScreenCaptureConfig;
  devices: readonly CameraDevice[];
  selectedDeviceId: string | null;
  screenDisabled: boolean;
  cameraDisabled: boolean;
  onScreenConfigChange: (config: ScreenCaptureConfig) => void;
  onCameraConfigChange: (config: ScreenCaptureConfig) => void;
  onSelectDevice: (deviceId: string | null) => void;
}

export function CaptureSettings({
  screenConfig,
  cameraConfig,
  devices,
  selectedDeviceId,
  screenDisabled,
  cameraDisabled,
  onScreenConfigChange,
  onCameraConfigChange,
  onSelectDevice,
}: CaptureSettingsProps) {
  return (
    <section className="capture-settings" aria-label="Capture settings">
      <fieldset disabled={screenDisabled}>
        <legend>Screen</legend>
        <VideoSettingsFields
          idPrefix="screen"
          config={screenConfig}
          audioLabel="Share system audio"
          onChange={onScreenConfigChange}
        />
      </fieldset>

      <fieldset disabled={cameraDisabled}>
        <legend>Camera</legend>
        <VideoSettingsFields
          idPrefix="camera"
          config={cameraConfig}
          audioLabel="Capture microphone"
          onChange={onCameraConfigChange}
        />

        <label>
          Camera device
          <select
            id="camera-device"
            value={selectedDeviceId ?? ''}
            disabled={devices.length === 0}
            onChange={(event) => onSelectDevice(event.target.value || null)}
          >
            <option value="">Browser default</option>
            {devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label}
              </option>
            ))}
          </select>
        </label>

        {devices.length === 0 && <p className="capture-hint">No cameras detected yet.</p>}
      </fieldset>
    </section>
  );
}
