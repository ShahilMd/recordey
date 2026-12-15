export interface CaptureSupport {
  readonly secureContext: boolean;
  readonly mediaDevices: boolean;
  readonly screen: boolean;
  readonly camera: boolean;
  readonly deviceEnumeration: boolean;
}

/**
 * Capabilities are checked at call time, never at module load, so tests and
 * non-browser environments (where `navigator` is absent) stay deterministic.
 */
export function detectCaptureSupport(): CaptureSupport {
  const mediaDevices = globalThis.navigator?.mediaDevices;

  return {
    secureContext: globalThis.isSecureContext === true,
    mediaDevices: typeof mediaDevices !== 'undefined',
    screen: typeof mediaDevices?.getDisplayMedia === 'function',
    camera: typeof mediaDevices?.getUserMedia === 'function',
    deviceEnumeration: typeof mediaDevices?.enumerateDevices === 'function',
  };
}
