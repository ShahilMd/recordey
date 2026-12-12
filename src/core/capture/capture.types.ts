export type CaptureState = 'idle' | 'requesting' | 'capturing';

export type CaptureHealth = 'idle' | 'live' | 'muted' | 'ended';

export  interface  CaptureSnapshot  {
  readonly state: CaptureState;
  readonly stream: MediaStream | null;
}

export interface CameraSnapshot extends CaptureSnapshot {
  readonly health: CaptureHealth;
}

export type CaptureListener = (snapshot: CaptureSnapshot) => void;

export type CameraListener = (snapshot: CameraSnapshot) => void;
