import type { CompositionOptions, RecordingDiagnostics } from '../composition/recording-performance.ts';
import { startRecordingCompositor } from '../composition/recording-compositor.ts';
import { DEFAULT_BACKGROUND_SETTINGS } from '../composition/scene-background.ts';
import type { WebcamLayout } from '../composition/scene-renderer.ts';
import { RecordingError } from './recording.errors.ts';

export interface RecordingInput {
  stream: MediaStream;
  release: () => void;
  getDiagnostics?: () => RecordingDiagnostics;
}

function liveAudioTracks(stream: MediaStream): MediaStreamTrack[] {
  return stream.getAudioTracks().filter((track) => track.readyState === 'live');
}

export async function prepareRecordingInput(
  screen: MediaStream,
  microphone: MediaStream | null,
  camera?: MediaStream | null,
  layout?: WebcamLayout,
  background = DEFAULT_BACKGROUND_SETTINGS,
  options?: CompositionOptions,
): Promise<RecordingInput> {
  const input = await prepareAudioInput(screen, microphone);
  if (!camera && background.background.kind === 'none') return input;

  let compositor: Awaited<ReturnType<typeof startRecordingCompositor>> | undefined;
  const release = () => {
    compositor?.release();
    compositor = undefined;
    input.release();
  };

  try {
    compositor = await startRecordingCompositor(screen, camera, layout, background, options);
    return {
      stream: new MediaStream([...compositor.stream.getVideoTracks(), ...input.stream.getAudioTracks()]),
      release,
      getDiagnostics: compositor.getDiagnostics,
    };
  } catch (error) {
    release();
    throw error;
  }
}

async function prepareAudioInput(
  screen: MediaStream,
  microphone: MediaStream | null,
): Promise<RecordingInput> {
  if (!microphone) {
    return { stream: screen, release: () => {} };
  }

  let context: AudioContext | undefined;
  let mixedOutput: MediaStream | undefined;
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    mixedOutput?.getTracks().forEach((track) => track.stop());
    if (context && context.state !== 'closed') {
      void context.close().catch(() => {});
    }
  };

  try {
    const screenAudio = liveAudioTracks(screen);
    if (screenAudio.length > 0) {
      if (typeof globalThis.AudioContext !== 'function') {
        throw new RecordingError(
          'unsupported',
          'This browser cannot mix shared audio and microphone audio.',
        );
      }
      context = new AudioContext();
    }

    const microphoneAudio = liveAudioTracks(microphone);
    if (microphoneAudio.length === 0) {
      throw new RecordingError('no-live-track', 'The microphone did not provide a live audio track.');
    }

    let audioTrack = microphoneAudio[0];
    if (context) {
      const destination = context.createMediaStreamDestination();
      mixedOutput = destination.stream;
      for (const track of [...screenAudio, ...microphoneAudio]) {
        if (track.readyState === 'live') {
          context.createMediaStreamSource(new MediaStream([track])).connect(destination);
        }
      }
      await context.resume();
      audioTrack = mixedOutput.getAudioTracks()[0];
    }

    return {
      stream: new MediaStream([...screen.getVideoTracks(), audioTrack]),
      release,
    };
  } catch (error) {
    release();
    if (error instanceof RecordingError) throw error;
    throw new RecordingError('recorder-error', 'Could not prepare recording audio.', { cause: error });
  }
}
