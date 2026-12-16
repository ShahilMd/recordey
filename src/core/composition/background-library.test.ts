import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BACKGROUND_LIBRARY,
  libraryBackgroundId,
} from './background-catalog.ts';
import {
  MAX_BACKGROUNDS,
  fitWithin,
  parseStoredBackgrounds,
  readBackgrounds,
  readStoredChoice,
  rememberBackground,
  restoreBackground,
  toStoredChoice,
  writeBackgrounds,
  writeStoredChoice,
  type BackgroundStore,
  type StoredBackground,
} from './background-library.ts';

class FakeStore implements BackgroundStore {
  readonly values = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('QuotaExceededError');
    }

    this.values.set(key, value);
  }
}

const stored = (id: string, createdAt = 0): StoredBackground => ({
  id,
  name: `${id}.png`,
  dataUrl: `data:image/png;base64,${id}`,
  createdAt,
});

test('an image smaller than the cap keeps its own size', () => {
  assert.deepEqual(fitWithin(1280, 720, 1600), { width: 1280, height: 720 });
});

test('the long edge is what gets capped, and the ratio survives', () => {
  assert.deepEqual(fitWithin(4000, 1000, 1600), { width: 1600, height: 400 });
  assert.deepEqual(fitWithin(1000, 4000, 1600), { width: 400, height: 1600 });
});

test('nonsense dimensions never produce a zero-sized canvas', () => {
  for (const [width, height] of [
    [0, 720],
    [-10, 720],
    [Number.NaN, 720],
    [Number.POSITIVE_INFINITY, 720],
  ] as const) {
    assert.deepEqual(fitWithin(width, height, 1600), { width: 1, height: 1 });
  }
});

test('a malformed library reads as empty rather than throwing', () => {
  for (const raw of [null, '', 'not json', '{}', '"string"', '[null, 1, []]']) {
    assert.deepEqual(parseStoredBackgrounds(raw), [], String(raw));
  }
});

test('entries missing a piece are dropped, and duplicates collapse', () => {
  const raw = JSON.stringify([
    stored('a'),
    { id: 'b', name: 'b.png', createdAt: 0 },
    { ...stored('c'), dataUrl: 'https://example.com/c.png' },
    stored('a'),
    stored('d'),
  ]);

  assert.deepEqual(
    parseStoredBackgrounds(raw).map((entry) => entry.id),
    ['a', 'd'],
  );
});

test('the library is capped on the way in', () => {
  const raw = JSON.stringify(Array.from({ length: 12 }, (_, index) => stored(`b${index}`)));

  assert.equal(parseStoredBackgrounds(raw).length, MAX_BACKGROUNDS);
});

test('a new upload goes to the front and pushes the oldest out', () => {
  const existing = [stored('old'), stored('older')];
  const next = rememberBackground(existing, stored('new'));

  assert.deepEqual(next.map((entry) => entry.id), ['new', 'old', 'older']);
  assert.equal(rememberBackground(Array.from({ length: 10 }, (_, i) => stored(`b${i}`)), stored('x')).length, MAX_BACKGROUNDS);
});

test('re-adding the same id does not duplicate it', () => {
  const next = rememberBackground([stored('a'), stored('b')], stored('b'));

  assert.deepEqual(next.map((entry) => entry.id), ['b', 'a']);
});

test('the library survives a write and a read', () => {
  const store = new FakeStore();
  const library = [stored('a'), stored('b')];

  assert.equal(writeBackgrounds(library, store), true);
  assert.deepEqual(readBackgrounds(store), library);
});

test('a full quota is reported instead of being swallowed', () => {
  const store = new FakeStore();
  store.failWrites = true;

  assert.equal(writeBackgrounds([stored('a')], store), false);
  assert.deepEqual(readBackgrounds(store), []);
});

test('storage that cannot be reached reads as empty', () => {
  const blocked: BackgroundStore = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
  };

  assert.deepEqual(readBackgrounds(blocked), []);
  assert.equal(writeBackgrounds([stored('a')], blocked), false);
  assert.equal(readStoredChoice(blocked), null);
});

test('each background kind is stored without the pixels', () => {
  assert.deepEqual(toStoredChoice({ kind: 'none' }), { kind: 'none' });
  assert.deepEqual(
    toStoredChoice({ kind: 'color', color: '#4656af' }),
    { kind: 'color', color: '#4656af' },
  );
  assert.deepEqual(
    toStoredChoice({
      kind: 'image',
      id: 'img',
      image: {} as HTMLImageElement,
      name: 'wallpaper.png',
    }),
    { kind: 'image', id: 'img' },
  );
});

test('the chosen background survives a reload', () => {
  const store = new FakeStore();

  writeStoredChoice({ kind: 'gradient', preset: { name: 'Fern', from: '#21574a', to: '#91b876' } }, store);

  assert.deepEqual(readStoredChoice(store), { kind: 'gradient', name: 'Fern' });
});

test('a stored choice with the wrong shape is ignored', () => {
  const store = new FakeStore();

  for (const raw of [
    'null',
    '[]',
    '{"kind":"gradient"}',
    '{"kind":"color","color":42}',
    '{"kind":"image"}',
    '{"kind":"mystery"}',
  ]) {
    store.setItem('screen-studio.background.v1', raw);
    assert.equal(readStoredChoice(store), null, raw);
  }
});

test('restoring rebuilds every kind except a deleted image', async () => {
  const library = [stored('kept')];
  const decode = async () => ({ naturalWidth: 1 }) as HTMLImageElement;

  assert.deepEqual(await restoreBackground({ kind: 'none' }, library), { kind: 'none' });
  assert.deepEqual(await restoreBackground({ kind: 'color', color: '#4656af' }, library), {
    kind: 'color',
    color: '#4656af',
  });

  const gradient = await restoreBackground({ kind: 'gradient', name: 'Fern' }, library);
  assert.equal(gradient?.kind === 'gradient' ? gradient.preset.name : null, 'Fern');

  assert.equal(await restoreBackground({ kind: 'gradient', name: 'Missing' }, library), null);
  assert.equal(await restoreBackground({ kind: 'color', color: 'red' }, library), null);
  assert.equal(await restoreBackground({ kind: 'image', id: 'gone' }, library, decode), null);

  const image = await restoreBackground({ kind: 'image', id: 'kept' }, library, decode);
  assert.equal(image?.kind, 'image');
  assert.equal(image?.kind === 'image' ? image.name : null, 'kept.png');
});

test('an image that no longer decodes is not restored', async () => {
  const failing = async () => {
    throw new Error('decode failed');
  };

  assert.equal(
    await restoreBackground({ kind: 'image', id: 'broken' }, [stored('broken')], failing),
    null,
  );
});

test('a library image restores from the catalog without being in localStorage', async () => {
  const image = BACKGROUND_LIBRARY[0];
  const id = libraryBackgroundId(image);
  let decodedId: string | null = null;
  const failStored = async () => {
    throw new Error('stored decoder should not run for a library image');
  };

  const restored = await restoreBackground(
    { kind: 'image', id },
    [],
    failStored,
    async (entry) => {
      decodedId = entry.id;
      return { naturalWidth: 1600 } as HTMLImageElement;
    },
  );

  assert.equal(decodedId, image.id);
  assert.equal(restored?.kind, 'image');
  assert.equal(restored?.kind === 'image' ? restored.id : null, id);
  assert.equal(restored?.kind === 'image' ? restored.name : null, image.name);
});

test('an unknown library id or a failed library decode restores to null', async () => {
  const failingStored = async () => {
    throw new Error('not used');
  };
  const failingLibrary = async () => {
    throw new Error('decode failed');
  };

  assert.equal(
    await restoreBackground(
      { kind: 'image', id: 'library:missing' },
      [],
      failingStored,
      failingLibrary,
    ),
    null,
  );
  assert.equal(
    await restoreBackground(
      { kind: 'image', id: libraryBackgroundId(BACKGROUND_LIBRARY[0]) },
      [],
      failingStored,
      failingLibrary,
    ),
    null,
  );
});
