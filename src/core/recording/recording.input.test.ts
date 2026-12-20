import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  FakeStream,
  FakeTrack,
  asStream,
} from '../capture/capture.test-utils.ts';
import { BACKGROUND_PRESETS } from '../composition/scene-background.ts';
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
  if (streamDescriptor) Object.defineProperty(globalThis, 'MediaStream', streamDescriptor);
  else Reflect.deleteProperty(globalThis, 'MediaStream');
  if (audioDescriptor) Object.defineProperty(globalThis, 'AudioContext', audioDescriptor);
  else Reflect.deleteProperty(globalThis, 'AudioContext');
});

test('shared audio is forwarded unchanged when microphone is off', async () => {
  const screen = asStream(new Stream([new Track('video'), new Track('audio')]));
  const input = await prepareRecordingInput(screen, null);
  assert.equal(input.stream, screen);
});

for (const screenSize of [null, 80, 95, 100]) {
  const mode = screenSize === null ? 'camera' : `${screenSize}% background`;
  test(`${mode} composition replaces screen video and keeps shared audio`, async (t) => {
    const screen = new Track('video');
    const camera = new Track('video');
    const shared = new Track('audio');
    const composed = new Track('video');
    const manualCapture = screenSize === 80;
    let requestedFrames = 0;
    const canvasTrack = Object.assign(composed, {
      requestFrame: () => {
        assert.ok(drawn.length > 0, 'a frame is requested after drawing the scene');
        requestedFrames += 1;
      },
    });
    screen.settings = { frameRate: 25 };
    const sources: Array<{ srcObject: MediaStream | null }> = [];
    const drawn: Array<{ source: unknown; bounds: number[] }> = [];
    const fills: number[][] = [];
    const gradientStops: [number, string][] = [];
    const layers: Array<{ width: number; height: number }> = [];
    let overlay: number[] = [];
    const mainContext: Record<string, unknown> = {
      canvas: null,
      fillRect: (...bounds: number[]) => { fills.push(bounds); },
      drawImage: (source: unknown, ...bounds: number[]) => { drawn.push({ source, bounds }); },
      createLinearGradient: () => ({
        addColorStop: (offset: number, color: string) => { gradientStops.push([offset, color]); },
      }),
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      roundRect: (...rectangle: number[]) => { overlay = rectangle; },
      clip: () => {},
      stroke: () => {},
    };
    let mainCanvasTaken = false;
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => mainContext,
      captureStream: (fps: number) => {
        assert.equal(fps, manualCapture ? 0 : 25);
        return new Stream([canvasTrack]);
      },
    };
    mainContext.canvas = canvas;
    const document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          if (!mainCanvasTaken) {
            mainCanvasTaken = true;
            return canvas;
          }
          // The static background layer is painted into its own offscreen canvas.
          const layer = {
            width: 0,
            height: 0,
            getContext: () => ({
              canvas: layer,
              fillRect: (...bounds: number[]) => { fills.push(bounds); },
              drawImage: () => {},
              createLinearGradient: () => ({
                addColorStop: (offset: number, color: string) => { gradientStops.push([offset, color]); },
              }),
              save: () => {},
              restore: () => {},
            }),
          };
          layers.push(layer);
          return layer;
        }
        const video = {
          srcObject: null,
          readyState: 2,
          videoWidth: 1920,
          videoHeight: screenSize === null ? 1080 : 1200,
          play: async () => {},
          pause: () => {},
        };
        sources.push(video);
        return video;
      },
    };
    Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
    Object.defineProperty(globalThis, 'HTMLMediaElement', {
      value: { HAVE_CURRENT_DATA: 2 },
      configurable: true,
    });
    if (manualCapture) {
      class FakeCanvasTrack { requestFrame() {} }
      Object.defineProperty(globalThis, 'CanvasCaptureMediaStreamTrack', {
        value: FakeCanvasTrack, configurable: true,
      });
    }
    t.after(() => {
      Reflect.deleteProperty(globalThis, 'document');
      Reflect.deleteProperty(globalThis, 'HTMLMediaElement');
      if (manualCapture) Reflect.deleteProperty(globalThis, 'CanvasCaptureMediaStreamTrack');
    });

    const input = await prepareRecordingInput(
      asStream(new Stream([screen, shared])),
      null,
      screenSize === null ? asStream(new Stream([camera])) : null,
      { shape: 'circle', position: 'top-left', size: 25, label: '' },
      screenSize === null ? undefined : { background: { kind: 'gradient', preset: BACKGROUND_PRESETS[0] }, screenSize, blur: 0 },
    );
    try {
      assert.deepEqual(input.stream.getTracks(), [composed, shared]);
      assert.equal(requestedFrames, manualCapture ? 1 : 0);
      assert.equal(drawn[0].source, layers[0]);
      assert.deepEqual(drawn.slice(1).map(({ source }) => source), sources);
      assert.equal(canvas.width, 1920);
      assert.equal(canvas.height, screenSize === null ? 1080 : 1200);
      const screenBounds = drawn[1].bounds.map((value) => Math.round(value * 10) / 10);
      if (screenSize === null) {
        assert.deepEqual(overlay, [39, 39, 480, 480, 240]);
      } else if (screenSize === 100) {
        assert.deepEqual(screenBounds, [0, 0, 1920, 1200]);
        assert.deepEqual(gradientStops, []);
        assert.deepEqual(fills, [[0, 0, 1920, 1200]]);
        assert.deepEqual(overlay, []);
      } else {
        assert.deepEqual(gradientStops, [[0, BACKGROUND_PRESETS[0].from], [1, BACKGROUND_PRESETS[0].to]]);
        assert.deepEqual(fills, [[0, 0, 1920, 1200]]);
        assert.deepEqual(screenBounds, screenSize === 95 ? [48, 30, 1824, 1140] : [192, 120, 1536, 960]);
      }
    } finally {
      input.release();
    }
    input.release();
    assert.equal(composed.stopCalls, 1);
    assert.equal(screen.stopCalls, 0);
    assert.equal(camera.stopCalls, 0);
    assert.equal(shared.stopCalls, 0);
    assert.ok(sources.every((source) => source.srcObject === null));
  });
}

test('a separately acquired microphone supplies audio and stays active when recording releases it', async () => {
  const video = new Track('video');
  const mic = new Track('audio');
  const input = await prepareRecordingInput(asStream(new Stream([video])), asStream(new Stream([mic])));
  assert.deepEqual(input.stream.getTracks(), [video, mic]);
  input.release();
  input.release();
  assert.equal(mic.stopCalls, 0);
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

  const input = await prepareRecordingInput(asStream(new Stream([video, shared])), asStream(new Stream([mic])));
  assert.deepEqual(connectedTracks, [shared, mic]);
  assert.deepEqual(input.stream.getTracks(), [video, mixed]);
  input.release();
  assert.equal(mic.stopCalls, 0);
  assert.equal(mixed.stopCalls, 1);
  assert.equal(shared.stopCalls, 0);
  assert.equal(video.stopCalls, 0);
  assert.equal(closed, true);
});
