import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CaptureError,
  getCaptureErrorMessage,
  isCancellation,
  toCaptureError,
} from './capture.errors.ts';

const DOM_ERROR_CASES = [
  ['NotAllowedError', 'permission-denied'],
  ['NotFoundError', 'no-device'],
  ['NotReadableError', 'device-busy'],
  ['OverconstrainedError', 'overconstrained'],
  ['AbortError', 'aborted'],
  ['SecurityError', 'permission-denied'],
] as const;

for (const [name, code] of DOM_ERROR_CASES) {
  test(`DOMException ${name} maps to ${code}`, () => {
    const original = new DOMException('browser said no', name);
    const error = toCaptureError(original);

    assert.ok(error instanceof CaptureError);
    assert.equal(error.name, 'CaptureError');
    assert.equal(error.code, code);
    assert.equal(error.cause, original, 'the original error is preserved as cause');
  });
}

test('a TypeError is mapped to unsupported', () => {
  const original = new TypeError('navigator.mediaDevices is undefined');

  assert.equal(toCaptureError(original).code, 'unsupported');
});

test('an unknown DOMException maps to unknown', () => {
  const original = new DOMException('who knows', 'NotSupportedError');
  const error = toCaptureError(original);

  assert.equal(error.code, 'unknown');
  assert.equal(error.cause, original);
});

test('a non-error rejection still becomes a CaptureError', () => {
  const error = toCaptureError('nope');

  assert.ok(error instanceof CaptureError);
  assert.equal(error.code, 'unknown');
  assert.equal(error.cause, 'nope');
});

test('an existing CaptureError passes through unchanged', () => {
  const original = new CaptureError('invalid-state');

  assert.equal(toCaptureError(original), original);
});

test('errors expose a user-facing message per code', () => {
  assert.match(getCaptureErrorMessage(new CaptureError('permission-denied')), /Permission/);
  assert.match(getCaptureErrorMessage(new CaptureError('no-device')), /No capture device/);
  assert.match(getCaptureErrorMessage(new DOMException('x', 'NotAllowedError')), /Permission/);
});

test('only the cancelled code counts as a cancellation', () => {
  assert.equal(isCancellation(new CaptureError('cancelled')), true);
  assert.equal(isCancellation(new CaptureError('aborted')), false);
  assert.equal(isCancellation(new CaptureError('permission-denied')), false);
  assert.equal(isCancellation(new DOMException('cancelled', 'AbortError')), false);
  assert.equal(isCancellation('cancelled'), false);
});

test('a browser AbortError is normalized, then still surfaced as a failure', () => {
  // Regression: mapping AbortError to 'cancelled' made App drop a real error.
  const browserError = new DOMException('The operation was aborted.', 'AbortError');
  const normalized = toCaptureError(browserError);

  assert.equal(normalized.code, 'aborted');
  assert.equal(isCancellation(normalized), false);
  assert.match(getCaptureErrorMessage(normalized), /aborted/i);
});
