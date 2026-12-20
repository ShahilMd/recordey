/**
 * Container/codec candidates, most specific first. The browser tells us what
 * it can actually produce; if nothing matches we pass no `mimeType` at all and
 * let the browser pick its own default.
 */
export const MIME_CANDIDATES: readonly string[] = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];

export interface RecorderSupport {
  isTypeSupported?: (mimeType: string) => boolean;
}

export function pickRecorderMimeType(
  recorder: RecorderSupport,
  candidates = MIME_CANDIDATES,
): string | null {
  if (typeof recorder.isTypeSupported !== 'function') {
    return null;
  }

  for (const candidate of candidates) {
    try {
      if (recorder.isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Some browsers throw for malformed candidates; keep looking.
    }
  }

  return null;
}

export function recordingExtension(mimeType: string | null): 'webm' | 'mp4' {
  return mimeType?.includes('mp4') ? 'mp4' : 'webm';
}
