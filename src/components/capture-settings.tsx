import {
  FRAME_RATE_OPTIONS,
  RESOLUTION_LABELS,
  RESOLUTION_OPTIONS,
} from '../core/capture/capture.presets';
import type { ScreenCaptureConfig } from '../core/capture/capture.types';
import type { CameraDevice } from '../core/capture/devices/camera-device.manager';
import {
  MorphSelect,
  MorphSelectContent,
  MorphSelectItem,
  MorphSelectTrigger,
  MorphSelectValue,
} from './motion/select-morph';

interface VideoSettingsFieldsProps {
  config: ScreenCaptureConfig;
  onChange: (config: ScreenCaptureConfig) => void;
}

// Every value crossing a listbox is a string; the casts below put it back into
// the union the config actually holds.
function VideoSettingsFields({ config, onChange }: VideoSettingsFieldsProps) {
  return (
    <>
      <label>
        Resolution
        <MorphSelect
          value={config.resolution}
          onValueChange={(value) =>
            onChange({ ...config, resolution: value as ScreenCaptureConfig['resolution'] })
          }
        >
          <MorphSelectTrigger>
            <MorphSelectValue />
          </MorphSelectTrigger>
          <MorphSelectContent>
            {RESOLUTION_OPTIONS.map((preset) => (
              <MorphSelectItem key={preset} value={preset}>
                {RESOLUTION_LABELS[preset]}
              </MorphSelectItem>
            ))}
          </MorphSelectContent>
        </MorphSelect>
      </label>

      <label>
        Frame rate
        <MorphSelect
          value={String(config.frameRate)}
          onValueChange={(value) =>
            onChange({
              ...config,
              frameRate: Number(value) as ScreenCaptureConfig['frameRate'],
            })
          }
        >
          <MorphSelectTrigger>
            <MorphSelectValue />
          </MorphSelectTrigger>
          <MorphSelectContent>
            {FRAME_RATE_OPTIONS.map((rate) => (
              // The trigger's label is registered from the item's text, and
              // only a single string is used - `{rate} FPS` is an array, so the
              // trigger would fall back to showing the bare number.
              <MorphSelectItem key={rate} value={String(rate)}>
                {`${rate} FPS`}
              </MorphSelectItem>
            ))}
          </MorphSelectContent>
        </MorphSelect>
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
    <div className="capture-settings">
      <fieldset disabled={screenDisabled}>
        <legend>Screen</legend>
        <VideoSettingsFields config={screenConfig} onChange={onScreenConfigChange} />
      </fieldset>

      <fieldset disabled={cameraDisabled}>
        <legend>Camera</legend>
        <VideoSettingsFields config={cameraConfig} onChange={onCameraConfigChange} />

        <label className="full-width">
          Camera device
          <MorphSelect
            value={selectedDeviceId ?? ''}
            disabled={devices.length === 0}
            onValueChange={(value) => onSelectDevice(value || null)}
          >
            <MorphSelectTrigger>
              <MorphSelectValue placeholder="Browser default" />
            </MorphSelectTrigger>
            <MorphSelectContent>
              <MorphSelectItem value="">Browser default</MorphSelectItem>
              {devices.map((device) => (
                <MorphSelectItem key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </MorphSelectItem>
              ))}
            </MorphSelectContent>
          </MorphSelect>
        </label>

        {devices.length === 0 && <p className="capture-hint">No cameras detected yet.</p>}
      </fieldset>
    </div>
  );
}
