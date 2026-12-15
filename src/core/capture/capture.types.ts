export type CaptureState = 'idle' | 'requesting' | 'capturing';

export type CaptureHealth = 'idle' | 'live' | 'muted' | 'ended';

export type ResolutionPreset = '720p' | '1080p' | '1440p';

export type FrameRate = 24 | 30 | 60;

export interface ScreenCaptureConfig {
  readonly resolution: ResolutionPreset;
  readonly frameRate: FrameRate;
  readonly audio: boolean;
}

export interface CameraCaptureConfig extends ScreenCaptureConfig {
  readonly deviceId: string | null;
}

export interface ActualCaptureSettings {
  readonly width: number | null;
  readonly height: number | null;
  readonly frameRate: number | null;
  readonly deviceId: string | null;
  readonly hasAudio: boolean;
}

export interface CaptureSnapshot {
  readonly state: CaptureState;
  readonly stream: MediaStream | null;
  readonly requested: ScreenCaptureConfig | null;
  readonly actual: ActualCaptureSettings | null;
}

export interface CameraSnapshot extends CaptureSnapshot {
  readonly health: CaptureHealth;
  readonly requested: CameraCaptureConfig | null;
}

export type CaptureListener = (snapshot: CaptureSnapshot) => void;

export type CameraListener = (snapshot: CameraSnapshot) => void;
