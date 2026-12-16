import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MIME_CANDIDATES,
  pickRecorderMimeType,
  recordingExtension,
} from './recording.mime.ts';

test('picks the first supported candidate in preference order', () => {
  assert.equal(
    pickRecorderMimeType({ isTypeSupported: () => true }),
    MIME_CANDIDATES[0],
  );

  assert.equal(
    pickRecorderMimeType({ isTypeSupported: (type) => type === 'video/webm' }),
    'video/webm',
  );

  assert.equal(
    pickRecorderMimeType({ isTypeSupported: (type) => type === 'video/mp4' }),
    'video/mp4',
  );
});

test('returns null when no candidate is supported', () => {
  assert.equal(pickRecorderMimeType({ isTypeSupported: () => false }), null);
});

test('returns null when the browser has no isTypeSupported', () => {
  assert.equal(pickRecorderMimeType({}), null);
});

test('a throwing isTypeSupported does not abort the search', () => {
  let calls = 0;

  const chosen = pickRecorderMimeType({
    isTypeSupported: (type) => {
      calls += 1;

      if (calls === 1) {
        throw new Error('bad candidate');
      }

      return type === 'video/webm';
    },
  });

  assert.equal(chosen, 'video/webm');
});

test('the download extension follows the mime type', () => {
  assert.equal(recordingExtension('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(recordingExtension('video/webm;codecs=vp9'), 'webm');
  assert.equal(recordingExtension(null), 'webm');
  assert.equal(recordingExtension(''), 'webm');
});
