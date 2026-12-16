import type {
  CameraCaptureConfig,
  FrameRate,
  ResolutionPreset,
  ScreenCaptureConfig,
} from './capture.types';

export const RESOLUTION_PRESETS: Record<
  ResolutionPreset,
  { readonly width: number; readonly height: number }
> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
  '1440p': { width: 2560, height: 1440 },
};

export const RESOLUTION_OPTIONS = Object.keys(RESOLUTION_PRESETS) as ResolutionPreset[];

export const RESOLUTION_LABELS: Record<ResolutionPreset, string> = {
  '720p': '720p — Standard',
  '1080p': '1080p — High',
  '1440p': '1440p — Ultra',
};

export const FRAME_RATE_OPTIONS: readonly FrameRate[] = [24, 30, 60];

export const DEFAULT_SCREEN_CONFIG: ScreenCaptureConfig = {
  resolution: '1080p',
  frameRate: 30,
  audio: false,
};

export const DEFAULT_CAMERA_CONFIG: CameraCaptureConfig = {
  ...DEFAULT_SCREEN_CONFIG,
  resolution: '720p',
  deviceId: null,
};

/**
 * Translates product presets into browser constraints.
 *
 * Resolution and frame rate are `ideal`: the browser falls back when the
 * source cannot honour them. A user-selected device is `exact`: they asked
 * for that physical device, so silently using another one would be wrong.
 */
export function toVideoConstraints(
  config: Pick<ScreenCaptureConfig, 'resolution' | 'frameRate'>,
  deviceId: string | null = null,
): MediaTrackConstraints {
  const size = RESOLUTION_PRESETS[config.resolution];

  const constraints: MediaTrackConstraints = {
    width: { ideal: size.width },
    height: { ideal: size.height },
    frameRate: { ideal: config.frameRate },
  };

  if (deviceId) {
    constraints.deviceId = { exact: deviceId };
  }

  return constraints;
}
