import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BACKGROUND_LIBRARY,
  FEATURED_LIBRARY,
  findLibraryImage,
  getLibrarySwatches,
  libraryBackgroundId,
  type BackgroundLibraryImage,
} from './background-catalog.ts';

test('the generated catalog has unique ids and app-served image URLs', () => {
  const ids = new Set(BACKGROUND_LIBRARY.map((image) => image.id));

  assert.ok(BACKGROUND_LIBRARY.length > 0);
  assert.equal(ids.size, BACKGROUND_LIBRARY.length);

  for (const image of BACKGROUND_LIBRARY) {
    assert.match(image.id, /^[a-z0-9-]+$/);
    assert.ok(image.name.length > 0);
    assert.equal(image.thumb, `/library/thumbs/${image.id}.webp`);
    assert.equal(image.full, `/library/full/${image.id}.webp`);
  }
});

test('one or two featured library images sit directly in the swatch grid', () => {
  assert.ok(FEATURED_LIBRARY.length >= 1 && FEATURED_LIBRARY.length <= 2);
  assert.equal(new Set(FEATURED_LIBRARY.map((image) => image.id)).size, FEATURED_LIBRARY.length);
});

test('library background ids round-trip through their prefixed form', () => {
  const image = BACKGROUND_LIBRARY[0];
  const id = libraryBackgroundId(image);

  assert.notEqual(id, image.id);
  assert.equal(findLibraryImage(id)?.id, image.id);
  assert.equal(findLibraryImage(image.id), null);
  assert.equal(findLibraryImage('library:does-not-exist'), null);
});

test('the active library pick is added to the grid only when it is not featured', () => {
  assert.deepEqual(
    getLibrarySwatches(null).map((image) => image.id),
    FEATURED_LIBRARY.map((image) => image.id),
  );

  const featured = FEATURED_LIBRARY[0];
  assert.deepEqual(
    getLibrarySwatches(libraryBackgroundId(featured)).map((image) => image.id),
    FEATURED_LIBRARY.map((image) => image.id),
  );

  const other = BACKGROUND_LIBRARY.find(
    (image) => !FEATURED_LIBRARY.some((featuredImage) => featuredImage.id === image.id),
  ) as BackgroundLibraryImage;

  assert.deepEqual(
    getLibrarySwatches(libraryBackgroundId(other)).map((image) => image.id),
    [...FEATURED_LIBRARY.map((image) => image.id), other.id],
  );
  assert.deepEqual(
    getLibrarySwatches('some-upload-id').map((image) => image.id),
    FEATURED_LIBRARY.map((image) => image.id),
  );
});
