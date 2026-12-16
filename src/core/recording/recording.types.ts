import type { RecordingError } from './recording.errors';

export type RecordingState = 'idle' | 'recording' | 'paused' | 'finalizing' | 'completed';

export interface RecordingSnapshot {
  readonly state: RecordingState;
  readonly blob: Blob | null;
  readonly mimeType: string | null;
  readonly error: RecordingError | null;
}

export type RecordingListener = (snapshot: RecordingSnapshot) => void;
