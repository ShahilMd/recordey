import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FakeStream, FakeTrack, asStream } from '../capture/capture.test-utils.ts';
import { videoBitrateFor } from './recording.bitrate.ts';
import { RecordingEngine } from './recording.engine.ts';
import { RecordingError } from './recording.errors.ts';
import {
  FakeMediaRecorder,
  installFakeMediaRecorder,
  restoreFakeMediaRecorder,
} from './recording.test-utils.ts';

afterEach(restoreFakeMediaRecorder);

const isRecordingError = (code: RecordingError['code']) => (error: unknown): boolean =>
  error instanceof RecordingError && error.code === code;

function setup(): {
  engine: RecordingEngine;
  recorder: FakeMediaRecorder;
  track: FakeTrack;
} {
  installFakeMediaRecorder();

  const track = new FakeTrack();
  const stream = new FakeStream([track]);
  const engine = new RecordingEngine();

  engine.start(asStream(stream));

  const recorder = FakeMediaRecorder.instances[0];

  if (!recorder) {
    throw new Error('the engine did not construct a recorder');
  }

  return { engine, recorder, track };
}

test('start moves to recording and chooses a supported mime type', () => {
  const { engine, recorder } = setup();

  assert.equal(recorder.startCalls, 1);
  assert.equal(recorder.mimeType, 'video/webm;codecs=vp9,opus');
  assert.deepEqual(engine.getSnapshot(), {
    state: 'recording',
    blob: null,
    mimeType: null,
    error: null,
  });
});

test('the recorder is given a bitrate for the size it will actually write', () => {
  installFakeMediaRecorder();
  const track = new FakeTrack();
  track.settings = { width: 1920, height: 1080, frameRate: 30 };

  new RecordingEngine().start(asStream(new FakeStream([track])));

  const recorder = FakeMediaRecorder.instances[0];
  assert.ok(recorder);
  assert.equal(recorder.videoBitsPerSecond, videoBitrateFor(1920, 1080, 30));
  assert.ok(
    (recorder.videoBitsPerSecond ?? 0) > 2_500_000,
    'the recorder must not keep the browser default',
  );
});

test('composited recordings prefer VP8 while keeping the original screen stream as the stop source', () => {
  installFakeMediaRecorder();
  const engine = new RecordingEngine();
  const output = asStream(new FakeStream([new FakeTrack()]));
  const screen = asStream(new FakeStream([new FakeTrack()]));

  engine.start(output, undefined, screen);
  assert.equal(FakeMediaRecorder.instances[0].mimeType, 'video/webm;codecs=vp8,opus');
  engine.dispose();
});

test('an unknown output size leaves the bitrate to the browser', () => {
  const { recorder } = setup();

  assert.equal(recorder.videoBitsPerSecond, undefined);
});

test('stop collects every chunk into one blob and resolves with it', async () => {
  const { engine, recorder, track } = setup();

  recorder.emitData(new Blob(['first']));
  recorder.emitData(new Blob(['second']));

  const pending = engine.stop();
  assert.equal(engine.getSnapshot().state, 'finalizing');

  recorder.emitStop();

  const blob = await pending;

  assert.equal(await blob.text(), 'firstsecond');
  assert.equal(blob.type, 'video/webm;codecs=vp9,opus');
  assert.equal(engine.getSnapshot().state, 'completed');
  assert.equal(engine.getSnapshot().blob, blob);
  assert.equal(engine.getSnapshot().mimeType, blob.type);
  assert.equal(engine.getSnapshot().error, null);
  assert.equal(track.stopCalls, 0, 'the engine never stops the capture tracks');
});

test('recording input stays alive through finalization and is released once', async () => {
  installFakeMediaRecorder();
  const engine = new RecordingEngine();
  const track = new FakeTrack();
  let releases = 0;
  engine.start(asStream(new FakeStream([track])), () => { releases += 1; });

  const pending = engine.stop();
  assert.equal(releases, 0);
  FakeMediaRecorder.instances[0].finish(new Blob(['final chunk']));
  assert.equal(await (await pending).text(), 'final chunk');
  assert.equal(releases, 1);
  assert.equal(track.stopCalls, 0);
  engine.dispose();
  assert.equal(releases, 1);
});

test('a zero-byte chunk is ignored', async () => {
  const { engine, recorder } = setup();

  recorder.emitData(new Blob([]));

  const pending = engine.stop();
  recorder.finish(new Blob(['video']));

  assert.equal(await (await pending).text(), 'video');
});

test('a missing stop event recovers collected video and releases the input', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  installFakeMediaRecorder();
  const engine = new RecordingEngine();
  let releases = 0;
  engine.start(asStream(new FakeStream([new FakeTrack()])), () => { releases += 1; });
  const recorder = FakeMediaRecorder.instances[0];
  recorder.emitData(new Blob(['saved chunk']));

  const pending = engine.stop();
  t.mock.timers.tick(10_000);

  assert.equal(await (await pending).text(), 'saved chunk');
  assert.equal(engine.getSnapshot().state, 'completed');
  assert.match(engine.getSnapshot().error?.message ?? '', /may end early/);
  recorder.finish(new Blob(['late chunk']));
  assert.equal(releases, 1);
  assert.equal(await (await engine.stop()).text(), 'saved chunk');
});

test('a missing stop event without video exits saving with an error', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine } = setup();
  const pending = engine.stop();
  t.mock.timers.tick(10_000);

  await assert.rejects(pending, /did not return a video/);
  assert.equal(engine.getSnapshot().state, 'idle');
  assert.equal(engine.getSnapshot().blob, null);
});

test('an empty recording reports an error instead of publishing a file', async () => {
  const { engine, recorder } = setup();
  const pending = engine.stop();
  recorder.emitStop();
  await assert.rejects(pending, /empty recording/);
  assert.equal(engine.getSnapshot().state, 'idle');
  assert.equal(engine.getSnapshot().blob, null);
});

test('a cleanup failure cannot hide the finished recording', async (t) => {
  installFakeMediaRecorder();
  t.mock.method(console, 'warn', () => {});
  const engine = new RecordingEngine();
  engine.start(asStream(new FakeStream([new FakeTrack()])), () => { throw new Error('cleanup failed'); });
  const pending = engine.stop();
  FakeMediaRecorder.instances[0].finish(new Blob(['video']));
  assert.equal(await (await pending).text(), 'video');
  assert.equal(engine.getSnapshot().state, 'completed');
});

test('repeated stop calls share the finalization promise', async () => {
  const { engine, recorder } = setup();

  const first = engine.stop();
  const second = engine.stop();

  assert.equal(first, second);
  assert.equal(recorder.stopCalls, 1, 'the recorder is stopped once');

  recorder.finish(new Blob(['once']));

  const [firstBlob, secondBlob] = await Promise.all([first, second]);

  assert.equal(firstBlob, secondBlob);
  assert.equal(await firstBlob.text(), 'once');
});

test('browser stop sharing finalizes through the same flow', async () => {
  const { engine, recorder, track } = setup();

  track.endExternally();

  assert.equal(engine.getSnapshot().state, 'finalizing');
  assert.equal(recorder.stopCalls, 1);

  const pending = engine.stop();
  recorder.finish(new Blob(['tail']));

  const blob = await pending;

  assert.equal(await blob.text(), 'tail');
  assert.equal(engine.getSnapshot().state, 'completed');
  assert.equal(recorder.stopCalls, 1, 'the ended track does not stop it twice');
});

test('browser stop sharing finalizes a paused composition while the canvas track is still live', async () => {
  installFakeMediaRecorder();
  const engine = new RecordingEngine();
  const screen = new FakeTrack();
  const canvas = new FakeTrack();
  const recordingInput = asStream(new FakeStream([canvas]));
  engine.start(recordingInput, () => canvas.stop(), asStream(new FakeStream([screen])));
  const recorder = FakeMediaRecorder.instances[0];
  assert.equal(recorder.stream, recordingInput);
  engine.pause();

  screen.endExternally();

  assert.equal(engine.getSnapshot().state, 'finalizing');
  assert.equal(canvas.readyState, 'live');
  const pending = engine.stop();
  recorder.finish(new Blob(['last composited chunk']));
  assert.equal(await (await pending).text(), 'last composited chunk');
  assert.equal(canvas.stopCalls, 1);
  assert.equal(screen.stopCalls, 0);
});

test('pause and resume preserve the same recorder and captured tracks', async () => {
  const { engine, recorder, track } = setup();
  recorder.emitData(new Blob(['before']));
  engine.pause();
  assert.equal(engine.getSnapshot().state, 'paused');
  assert.equal(recorder.state, 'paused');
  assert.equal(track.stopCalls, 0);
  assert.throws(() => engine.start(recorder.stream), isRecordingError('invalid-state'));
  assert.throws(() => engine.pause(), isRecordingError('invalid-state'));

  engine.resume();
  assert.equal(engine.getSnapshot().state, 'recording');
  assert.equal(recorder.state, 'recording');
  assert.equal(FakeMediaRecorder.instances.length, 1);
  assert.throws(() => engine.resume(), isRecordingError('invalid-state'));
  const result = engine.stop();
  recorder.finish(new Blob(['after']));
  assert.equal(await (await result).text(), 'beforeafter');
});

test('both stop paths finalize a paused recording exactly once', async () => {
  for (const stopFromBrowser of [false, true]) {
    const { engine, recorder, track } = setup();
    engine.pause();
    if (stopFromBrowser) track.endExternally();

    const pending = engine.stop();
    assert.equal(engine.getSnapshot().state, 'finalizing');
    assert.equal(engine.stop(), pending);
    recorder.finish(new Blob(['final chunk']));
    assert.equal(await (await pending).text(), 'final chunk');
    assert.equal(engine.getSnapshot().state, 'completed');
    assert.equal(recorder.stopCalls, 1);
  }
});

test('a track ending after the button was pressed produces one result', async () => {
  const { engine, recorder, track } = setup();

  const pending = engine.stop();
  track.endExternally();

  assert.equal(recorder.stopCalls, 1);

  recorder.finish(new Blob(['one']));

  const blob = await pending;

  assert.equal(await blob.text(), 'one');
  assert.equal(FakeMediaRecorder.instances.length, 1);
});

test('stop after completion resolves the existing blob', async () => {
  const { engine, recorder } = setup();

  const pending = engine.stop();
  recorder.finish(new Blob(['done']));
  const blob = await pending;

  assert.equal(await engine.stop(), blob);
});

test('stop without an active recording rejects as an invalid state', async () => {
  installFakeMediaRecorder();

  const engine = new RecordingEngine();

  await assert.rejects(engine.stop(), isRecordingError('invalid-state'));
});

test('start rejects while recording or finalizing', () => {
  const { engine, recorder } = setup();
  const otherStream = asStream(new FakeStream([new FakeTrack()]));

  assert.throws(() => engine.start(otherStream), isRecordingError('invalid-state'));

  engine.stop();
  assert.throws(() => engine.start(otherStream), isRecordingError('invalid-state'));

  recorder.emitStop();
});

test('start rejects a stream without a live video track', () => {
  installFakeMediaRecorder();

  const engine = new RecordingEngine();
  const ended = new FakeTrack();
  ended.readyState = 'ended';

  assert.throws(
    () => engine.start(asStream(new FakeStream([]))),
    isRecordingError('no-live-track'),
  );
  assert.throws(
    () => engine.start(asStream(new FakeStream([ended]))),
    isRecordingError('no-live-track'),
  );
  assert.equal(FakeMediaRecorder.instances.length, 0);
});

test('start rejects when MediaRecorder is unavailable', () => {
  installFakeMediaRecorder();
  Reflect.deleteProperty(globalThis, 'MediaRecorder');

  const engine = new RecordingEngine();

  assert.throws(
    () => engine.start(asStream(new FakeStream([new FakeTrack()]))),
    isRecordingError('unsupported'),
  );
});

test('starting a new take discards the previous result', async () => {
  const { engine, recorder } = setup();

  const pending = engine.stop();
  recorder.finish(new Blob(['first take']));
  await pending;

  assert.equal(engine.getSnapshot().state, 'completed');

  engine.start(asStream(new FakeStream([new FakeTrack()])));

  assert.equal(FakeMediaRecorder.instances.length, 2);
  assert.deepEqual(engine.getSnapshot(), {
    state: 'recording',
    blob: null,
    mimeType: null,
    error: null,
  });
});

test('a recorder error rejects the pending stop and resets to idle', async () => {
  const { engine, recorder } = setup();
  const failure = new DOMException('encoder failed', 'EncodingError');

  const pending = engine.stop();
  recorder.emitError(failure);

  await assert.rejects(pending, (error: unknown) => {
    return (
      error instanceof RecordingError &&
      error.code === 'recorder-error' &&
      error.cause === failure
    );
  });

  assert.equal(engine.getSnapshot().state, 'idle');
  assert.equal(engine.getSnapshot().blob, null);
  assert.equal(engine.getSnapshot().error?.cause, failure);
});

test('a recorder error before stop is reported in the snapshot', () => {
  const { engine, recorder } = setup();

  recorder.emitError(new DOMException('encoder failed', 'EncodingError'));

  assert.equal(engine.getSnapshot().state, 'idle');
  assert.equal(engine.getSnapshot().error?.code, 'recorder-error');
});

test('dispose stops the recorder quietly and detaches the track listeners', () => {
  const { engine, recorder, track } = setup();
  let notifications = 0;

  engine.subscribe(() => {
    notifications += 1;
  });

  engine.dispose();

  assert.equal(recorder.stopCalls, 1);
  assert.equal(engine.getSnapshot().state, 'idle');

  const notificationCount = notifications;
  track.endExternally();

  assert.equal(notifications, notificationCount);
});

test('previous take listeners do not affect a new take', async () => {
  const { engine, recorder, track } = setup();

  const pending = engine.stop();
  recorder.finish(new Blob(['first']));
  await pending;

  engine.start(asStream(new FakeStream([new FakeTrack()])));

  track.endExternally();

  assert.equal(engine.getSnapshot().state, 'recording');
});
