export type RecordingErrorCode =
  | 'unsupported'
  | 'invalid-state'
  | 'no-live-track'
  | 'recorder-error';

const DEFAULT_MESSAGES: Record<RecordingErrorCode, string> = {
  unsupported: 'Recording is not supported in this browser.',
  'invalid-state': 'The recorder is not in a state that allows that action.',
  'no-live-track': 'Recording requires a stream with a live video track.',
  'recorder-error': 'The browser could not finish the recording.',
};

export class RecordingError extends Error {
  readonly code: RecordingErrorCode;

  constructor(code: RecordingErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? DEFAULT_MESSAGES[code], options);
    this.name = 'RecordingError';
    this.code = code;
  }
}

export function getRecordingErrorMessage(error: unknown): string {
  return error instanceof RecordingError
    ? error.message
    : DEFAULT_MESSAGES['recorder-error'];
}
