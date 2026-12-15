import { getCaptureErrorMessage } from '../capture/capture.errors.ts';
import { RecordingError } from './recording.errors.ts';

export interface RecordingInput {
  stream: MediaStream;
  release: () => void;
}

function liveAudioTracks(stream: MediaStream): MediaStreamTrack[] {
  return stream.getAudioTracks().filter((track) => track.readyState === 'live');
}

export async function prepareRecordingInput(
  screen: MediaStream,
  includeMicrophone: boolean,
): Promise<RecordingInput> {
  if (!includeMicrophone) {
    return { stream: screen, release: () => {} };
  }

  let microphone: MediaStream | undefined;
  let context: AudioContext | undefined;
  let mixedOutput: MediaStream | undefined;
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    microphone?.getTracks().forEach((track) => track.stop());
    mixedOutput?.getTracks().forEach((track) => track.stop());
    if (context && context.state !== 'closed') {
      void context.close().catch(() => {});
    }
  };

  try {
    const mediaDevices = globalThis.navigator?.mediaDevices;
    if (typeof mediaDevices?.getUserMedia !== 'function') {
      throw new RecordingError('unsupported', 'Microphone capture is unavailable in this browser.');
    }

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

    try {
      microphone = await mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (error) {
      throw new RecordingError('recorder-error', `Microphone: ${getCaptureErrorMessage(error)}`, {
        cause: error,
      });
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
