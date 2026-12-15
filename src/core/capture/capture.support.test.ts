import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { detectCaptureSupport } from './capture.support.ts';
import { restoreNavigator } from './capture.test-utils.ts';

const originalSecureContext = Object.getOwnPropertyDescriptor(
  globalThis,
  'isSecureContext',
);

function setSecureContext(value: boolean): void {
  Object.defineProperty(globalThis, 'isSecureContext', {
    value,
    configurable: true,
    writable: true,
  });
}

function setNavigator(value: unknown): void {
  Object.defineProperty(globalThis, 'navigator', {
    value,
    configurable: true,
  });
}

afterEach(() => {
  restoreNavigator();

  if (originalSecureContext) {
    Object.defineProperty(globalThis, 'isSecureContext', originalSecureContext);
  } else {
    Reflect.deleteProperty(globalThis, 'isSecureContext');
  }
});

test('a secure context without mediaDevices reports everything unavailable', () => {
  setSecureContext(true);
  setNavigator({});

  assert.deepEqual(detectCaptureSupport(), {
    secureContext: true,
    mediaDevices: false,
    screen: false,
    camera: false,
    deviceEnumeration: false,
  });
});

test('a secure context with the full mediaDevices API reports full support', () => {
  setSecureContext(true);
  setNavigator({
    mediaDevices: {
      getDisplayMedia: () => Promise.resolve(),
      getUserMedia: () => Promise.resolve(),
      enumerateDevices: () => Promise.resolve([]),
    },
  });

  assert.deepEqual(detectCaptureSupport(), {
    secureContext: true,
    mediaDevices: true,
    screen: true,
    camera: true,
    deviceEnumeration: true,
  });
});

test('an insecure context is reported even when the APIs exist', () => {
  setSecureContext(false);
  setNavigator({
    mediaDevices: {
      getDisplayMedia: () => Promise.resolve(),
    },
  });

  const support = detectCaptureSupport();

  assert.equal(support.secureContext, false);
  assert.equal(support.screen, true);
  assert.equal(support.camera, false);
});

test('support is evaluated at call time, not module load', () => {
  setSecureContext(true);
  setNavigator({});
  assert.equal(detectCaptureSupport().camera, false);

  setNavigator({
    mediaDevices: { getUserMedia: () => Promise.resolve() },
  });
  assert.equal(detectCaptureSupport().camera, true);
});
