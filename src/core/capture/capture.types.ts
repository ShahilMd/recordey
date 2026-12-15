export type CaptureState = 'idle' | 'requesting' | 'capturing';

export type CaptureHealth = 'idle' | 'live' | 'muted' | 'ended';

export  interface  CaptureSnapshot  {
  readonly state: CaptureState;
  readonly stream: MediaStream | null;
}

export interface CameraSnapshot extends CaptureSnapshot {
  readonly health: CaptureHealth;
}

export type ResulutionPreset = "720p" | "1080p" | "1440p"
export type FrameRates = 24 | 30 |60


export interface  ScreenCaptureConfig {
  resulution: ResulutionPreset,
  frame: FrameRates,
  audio: boolean,
  camera: boolean
}

export type CaptureListener = (snapshot: CaptureSnapshot) => void;

export type CameraListener = (snapshot: CameraSnapshot) => void;
