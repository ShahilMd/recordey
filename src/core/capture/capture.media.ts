import type { ActualCaptureSettings } from './capture.types';

function toPositiveNumber(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export function hasLiveVideoTrack(stream: MediaStream): boolean {
  return stream.getVideoTracks().some((track) => track.readyState === 'live');
}

/**
 * Reads what the browser actually produced.
 *
 * Requested settings are a wish; `getSettings()` is the truth. Fields are
 * optional per spec and some platforms report `0`, so normalize to `null`.
 */
export function readActualSettings(stream: MediaStream): ActualCaptureSettings {
  const videoTrack = stream.getVideoTracks()[0];
  const settings: MediaTrackSettings = videoTrack?.getSettings() ?? {};

  return {
    width: toPositiveNumber(settings.width),
    height: toPositiveNumber(settings.height),
    frameRate: toPositiveNumber(settings.frameRate),
    deviceId: settings.deviceId || null,
    hasAudio: stream.getAudioTracks().length > 0,
  };
}
