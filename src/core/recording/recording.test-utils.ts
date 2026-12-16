export const DEFAULT_SUPPORTED_MIME_TYPES: readonly string[] = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];

class FakeDataEvent extends Event {
  readonly data: Blob;

  constructor(data: Blob) {
    super('dataavailable');
    this.data = data;
  }
}

class FakeErrorEvent extends Event {
  readonly error: unknown;

  constructor(error: unknown) {
    super('error');
    this.error = error;
  }
}

/**
 * A controllable MediaRecorder. `stop()` only flips the state (as the spec
 * allows events to be queued); tests drive `emitData`/`emitStop` explicitly
 * so they can assert the finalizing window.
 */
export class FakeMediaRecorder extends EventTarget {
  static supportedMimeTypes: readonly string[] = DEFAULT_SUPPORTED_MIME_TYPES;
  static instances: FakeMediaRecorder[] = [];

  static isTypeSupported(mimeType: string): boolean {
    return FakeMediaRecorder.supportedMimeTypes.includes(mimeType);
  }

  static reset(): void {
    FakeMediaRecorder.supportedMimeTypes = DEFAULT_SUPPORTED_MIME_TYPES;
    FakeMediaRecorder.instances = [];
  }

  readonly stream: MediaStream;
  state: MediaRecorder['state'] = 'inactive';
  mimeType: string;
  videoBitsPerSecond: number | undefined;
  startCalls = 0;
  stopCalls = 0;

  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    super();
    this.stream = stream;
    this.mimeType = options?.mimeType ?? 'video/webm';
    this.videoBitsPerSecond = options?.videoBitsPerSecond;
    FakeMediaRecorder.instances.push(this);
  }

  start(): void {
    this.startCalls += 1;
    this.state = 'recording';
    this.dispatchEvent(new Event('start'));
  }

  stop(): void {
    this.stopCalls += 1;

    if (this.state === 'inactive') {
      throw new DOMException('The recorder is inactive.', 'InvalidStateError');
    }

    this.state = 'inactive';
  }

  pause(): void {
    if (this.state !== 'recording') throw new Error('Recorder is not recording.');
    this.state = 'paused';
  }

  resume(): void {
    if (this.state !== 'paused') throw new Error('Recorder is not paused.');
    this.state = 'recording';
  }

  emitData(data: Blob): void {
    this.dispatchEvent(new FakeDataEvent(data));
  }

  emitStop(): void {
    this.state = 'inactive';
    this.dispatchEvent(new Event('stop'));
  }

  finish(lastChunk?: Blob): void {
    if (lastChunk) {
      this.emitData(lastChunk);
    }

    this.emitStop();
  }

  emitError(error: unknown): void {
    this.state = 'inactive';
    this.dispatchEvent(new FakeErrorEvent(error));
  }
}

const originalMediaRecorder = Object.getOwnPropertyDescriptor(
  globalThis,
  'MediaRecorder',
);

export function installFakeMediaRecorder(options?: {
  supported?: readonly string[];
}): void {
  FakeMediaRecorder.reset();

  if (options?.supported) {
    FakeMediaRecorder.supportedMimeTypes = options.supported;
  }

  Object.defineProperty(globalThis, 'MediaRecorder', {
    value: FakeMediaRecorder,
    configurable: true,
    writable: true,
  });
}

export function restoreFakeMediaRecorder(): void {
  if (originalMediaRecorder) {
    Object.defineProperty(globalThis, 'MediaRecorder', originalMediaRecorder);
  } else {
    Reflect.deleteProperty(globalThis, 'MediaRecorder');
  }
}
