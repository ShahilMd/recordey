import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  FakeStream,
  FakeTrack,
  asStream,
  installMediaDevices,
  restoreNavigator,
} from '../capture/capture.test-utils.ts';
import { prepareRecordingInput } from './recording.input.ts';

class Track extends FakeTrack {
  kind: 'audio' | 'video';

  constructor(kind: 'audio' | 'video') {
    super();
    this.kind = kind;
  }
}

class Stream extends FakeStream {
  constructor(tracks: Track[]) {
    super(tracks.filter((track) => track.kind === 'video'),
      tracks.filter((track) => track.kind === 'audio'));
  }
}

const streamDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
const audioDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');

beforeEach(() => {
  Object.defineProperty(globalThis, 'MediaStream', { value: Stream, configurable: true });
});

afterEach(() => {
  restoreNavigator();
  if (streamDescriptor) Object.defineProperty(globalThis, 'MediaStream', streamDescriptor);
  else Reflect.deleteProperty(globalThis, 'MediaStream');
  if (audioDescriptor) Object.defineProperty(globalThis, 'AudioContext', audioDescriptor);
  else Reflect.deleteProperty(globalThis, 'AudioContext');
});

test('shared audio is forwarded unchanged when microphone is off', async () => {
  const screen = asStream(new Stream([new Track('video'), new Track('audio')]));
  const input = await prepareRecordingInput(screen, false);
  assert.equal(input.stream, screen);
});

test('microphone-only audio works without activating a camera', async () => {
  const video = new Track('video');
  const mic = new Track('audio');
  installMediaDevices({
    getUserMedia: async (options) => {
      assert.deepEqual(options, { audio: true, video: false });
      return asStream(new Stream([mic]));
    },
  });
  const input = await prepareRecordingInput(asStream(new Stream([video])), true);
  assert.deepEqual(input.stream.getTracks(), [video, mic]);
  input.release();
  input.release();
  assert.equal(mic.stopCalls, 1);
  assert.equal(video.stopCalls, 0);
});

test('shared and microphone audio feed one recording track', async () => {
  const video = new Track('video');
  const shared = new Track('audio');
  const mic = new Track('audio');
  const mixed = new Track('audio');
  const connectedTracks: FakeTrack[] = [];
  let closed = false;
  const destination = { stream: new Stream([mixed]) };
  class AudioContextMock {
    state = 'suspended';
    createMediaStreamDestination() { return destination; }
    createMediaStreamSource(stream: Stream) {
      return { connect: () => { connectedTracks.push(...stream.getAudioTracks()); } };
    }
    async resume() { this.state = 'running'; }
    async close() { closed = true; }
  }
  Object.defineProperty(globalThis, 'AudioContext', {
    value: AudioContextMock,
    configurable: true,
  });
  installMediaDevices({ getUserMedia: async () => asStream(new Stream([mic])) });

  const input = await prepareRecordingInput(asStream(new Stream([video, shared])), true);
  assert.deepEqual(connectedTracks, [shared, mic]);
  assert.deepEqual(input.stream.getTracks(), [video, mixed]);
  input.release();
  assert.equal(mic.stopCalls, 1);
  assert.equal(mixed.stopCalls, 1);
  assert.equal(shared.stopCalls, 0);
  assert.equal(video.stopCalls, 0);
  assert.equal(closed, true);
});
