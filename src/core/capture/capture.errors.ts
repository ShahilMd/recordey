export type CaptureErrorCode =
  | 'unsupported'
  | 'cancelled'
  | 'permission-denied'
  | 'no-device'
  | 'device-busy'
  | 'overconstrained'
  | 'no-live-track'
  | 'invalid-state'
  | 'unknown';

const DEFAULT_MESSAGES: Record<CaptureErrorCode, string> = {
  unsupported: 'Capture is not supported in this browser or context.',
  cancelled: 'Capture request was cancelled.',
  'permission-denied':
    'Permission was denied. Allow capture in your browser settings and try again.',
  'no-device': 'No capture device was found.',
  'device-busy': 'The capture device is already in use by another application.',
  overconstrained: 'The requested capture settings are not supported by this device.',
  'no-live-track': 'The selected source did not provide a live video track.',
  'invalid-state': 'Capture is already active or pending.',
  unknown: 'Capture failed. Check your browser and device, then try again.',
};

const DOM_ERROR_CODES: Record<string, CaptureErrorCode> = {
  NotAllowedError: 'permission-denied',
  NotFoundError: 'no-device',
  NotReadableError: 'device-busy',
  OverconstrainedError: 'overconstrained',
  AbortError: 'cancelled',
  SecurityError: 'permission-denied',
  TypeError: 'unsupported',
};

export class CaptureError extends Error {
  readonly code: CaptureErrorCode;

  constructor(code: CaptureErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? DEFAULT_MESSAGES[code], options);
    this.name = 'CaptureError';
    this.code = code;
  }
}

/**
 * Normalizes browser failures into a stable, UI-friendly error taxonomy.
 * The original error is preserved as `cause` for debugging.
 */
export function toCaptureError(error: unknown): CaptureError {
  if (error instanceof CaptureError) {
    return error;
  }

  if (error instanceof DOMException) {
    const code = DOM_ERROR_CODES[error.name];

    if (code) {
      return new CaptureError(code, DEFAULT_MESSAGES[code], { cause: error });
    }
  }

  if (error instanceof Error && DOM_ERROR_CODES[error.name]) {
    const code = DOM_ERROR_CODES[error.name];
    return new CaptureError(code, DEFAULT_MESSAGES[code], { cause: error });
  }

  return new CaptureError('unknown', DEFAULT_MESSAGES.unknown, { cause: error });
}

export function getCaptureErrorMessage(error: unknown): string {
  return toCaptureError(error).message;
}

export function isCancellation(error: unknown): boolean {
  return error instanceof CaptureError && error.code === 'cancelled';
}
