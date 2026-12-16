import { RESOLUTION_PRESETS } from '../capture/capture.presets.ts';
import type { ScreenCaptureConfig } from '../capture/capture.types.ts';

export type RecordingQuality = Pick<ScreenCaptureConfig, 'resolution' | 'frameRate'>;

export interface CompositionOptions {
  quality: RecordingQuality;
  isRecording: () => boolean;
}

export function getRecordingSize(width: number, height: number, quality?: RecordingQuality) {
  if (!quality) return { width, height };
  const preset = RESOLUTION_PRESETS[quality.resolution];
  const portrait = height > width;
  const scale = Math.min(1, (portrait ? preset.height : preset.width) / width,
    (portrait ? preset.width : preset.height) / height);
  if (scale === 1) return { width, height };
  return {
    width: Math.max(2, Math.floor(width * scale / 2) * 2),
    height: Math.max(2, Math.floor(height * scale / 2) * 2),
  };
}

export function createFrameTiming(targetFps: number) {
  let previous: number | undefined;
  let frames = 0;
  let intervals = 0;
  let totalGap = 0;
  let longestGap = 0;
  let lateGaps = 0;

  return {
    sample(time: number, recording: boolean) {
      if (!recording) {
        previous = undefined;
        return;
      }
      frames += 1;
      if (previous !== undefined) {
        const gap = time - previous;
        intervals += 1;
        totalGap += gap;
        longestGap = Math.max(longestGap, gap);
        if (gap > 1500 / targetFps) lateGaps += 1;
      }
      previous = time;
    },
    snapshot: () => ({
      frames,
      averageGap: intervals ? totalGap / intervals : null,
      longestGap: intervals ? longestGap : null,
      lateGaps,
    }),
  };
}

export type RecordingDiagnostics = ReturnType<ReturnType<typeof createFrameTiming>['snapshot']> & {
  width: number;
  height: number;
  targetFps: number;
};
