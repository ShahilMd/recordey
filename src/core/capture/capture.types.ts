export type CaptureState = 'idle' | 'requesting' | 'capturing';

export type CaptureHealth = 'idle' | 'live' | 'muted' | 'ended';

export  interface  CaptureSnapshot  {
  state: CaptureState;
  stream: MediaStream | null;
}

export interface CameraSnapshot extends CaptureSnapshot {
  health: CaptureHealth;
}

export type CaptureListener = (snapshot: CaptureSnapshot) => void;

export type CameraListener = (snapshot: CameraSnapshot) => void;
