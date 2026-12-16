import {
  findLibraryImage,
  libraryBackgroundId,
  type BackgroundLibraryImage,
} from './background-catalog.ts';
import { BACKGROUND_PRESETS, type SceneBackground } from './scene-background.ts';

/**
 * Uploaded backgrounds are the only thing a user builds up in this app that
 * survives between sessions, so losing them on reload is worse than losing a
 * setting. They live in `localStorage`: no server, no permissions, and the
 * whole library is one JSON string.
 *
 * The price is space. localStorage holds roughly 5 MB, base64 inflates bytes by
 * a third, and a single phone photo is 4 MB before either applies. So images
 * are re-encoded on the way in instead of being stored as the original file -
 * see `MAX_BACKGROUND_EDGE`.
 */

export interface StoredBackground {
  id: string;
  /** The original file name, used as the swatch's accessible label. */
  name: string;
  /** `data:image/...;base64,...` - already re-encoded and downscaled. */
  dataUrl: string;
  createdAt: number;
}

/**
 * Enough for a few looks without letting the library fill the whole quota on
 * its own. The oldest entry is dropped when the cap is exceeded.
 */
export const MAX_BACKGROUNDS = 6;

/**
 * Longest edge kept when re-encoding. Wider than the preview can show, close to
 * a 1080p screen, and a fraction of the bytes of a 12 MP photo - the image is
 * often blurred as a backdrop anyway.
 */
export const MAX_BACKGROUND_EDGE = 1600;

/** WebP at this quality is visually clean for photographic backgrounds. */
const ENCODE_QUALITY = 0.82;

const LIBRARY_KEY = 'screen-studio.backgrounds.v1';
const CHOICE_KEY = 'screen-studio.background.v1';

/**
 * The slice of `Storage` this module needs. Injectable so the rules can be
 * tested without a browser, and so a caller can hand in a scoped store.
 */
export interface BackgroundStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStore(): BackgroundStore | null {
  try {
    return globalThis.localStorage;
  } catch {
    // Merely touching `localStorage` throws when storage is blocked (private
    // windows, third-party frames). There is nothing to fall back to.
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Scale a bitmap down to fit `maxEdge`, never up. Aspect ratio is preserved. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (!isPositive(width) || !isPositive(height) || !isPositive(maxEdge)) {
    return { width: 1, height: 1 };
  }

  const scale = Math.min(1, maxEdge / Math.max(width, height));

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function isStoredBackground(value: unknown): value is StoredBackground {
  if (!isObject(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    typeof value.dataUrl === 'string' &&
    value.dataUrl.startsWith('data:image/') &&
    typeof value.createdAt === 'number' &&
    Number.isFinite(value.createdAt)
  );
}

/**
 * Read a library back, discarding anything that is not a complete entry. The
 * stored string is user-editable and survives version changes, so it is parsed
 * defensively rather than trusted.
 */
export function parseStoredBackgrounds(raw: string | null): StoredBackground[] {
  if (!raw) {
    return [];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const seen = new Set<string>();
  const backgrounds: StoredBackground[] = [];

  for (const entry of parsed) {
    if (!isStoredBackground(entry) || seen.has(entry.id)) {
      continue;
    }

    seen.add(entry.id);
    backgrounds.push({
      id: entry.id,
      name: entry.name,
      dataUrl: entry.dataUrl,
      createdAt: entry.createdAt,
    });

    if (backgrounds.length === MAX_BACKGROUNDS) {
      break;
    }
  }

  return backgrounds;
}

/** Newest first, one entry per id, at most `max` entries. */
export function rememberBackground(
  backgrounds: readonly StoredBackground[],
  next: StoredBackground,
  max = MAX_BACKGROUNDS,
): StoredBackground[] {
  const kept = backgrounds.filter((background) => background.id !== next.id);

  return [next, ...kept].slice(0, Math.max(1, max));
}

export function readBackgrounds(store: BackgroundStore | null = browserStore()): StoredBackground[] {
  if (!store) {
    return [];
  }

  try {
    return parseStoredBackgrounds(store.getItem(LIBRARY_KEY));
  } catch {
    return [];
  }
}

/**
 * Persist the whole library. Returns whether it landed: a quota failure has to
 * reach the UI, because an image that only exists for this session is a
 * promise the app should not quietly break.
 */
export function writeBackgrounds(
  backgrounds: readonly StoredBackground[],
  store: BackgroundStore | null = browserStore(),
): boolean {
  if (!store) {
    return false;
  }

  try {
    store.setItem(LIBRARY_KEY, JSON.stringify(backgrounds.slice(0, MAX_BACKGROUNDS)));
    return true;
  } catch {
    return false;
  }
}

/**
 * What was chosen, in a form that survives a reload. An image is referenced by
 * id - the pixels live in the library, and the decoded element never would.
 */
export type StoredChoice =
  | { kind: 'none' }
  | { kind: 'gradient'; name: string }
  | { kind: 'color'; color: string }
  | { kind: 'image'; id: string };

export function toStoredChoice(background: SceneBackground): StoredChoice {
  switch (background.kind) {
    case 'none':
      return { kind: 'none' };
    case 'gradient':
      return { kind: 'gradient', name: background.preset.name };
    case 'color':
      return { kind: 'color', color: background.color };
    case 'image':
      return { kind: 'image', id: background.id };
  }
}

export function readStoredChoice(
  store: BackgroundStore | null = browserStore(),
): StoredChoice | null {
  if (!store) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(store.getItem(CHOICE_KEY) ?? 'null');
  } catch {
    return null;
  }

  if (!isObject(parsed)) {
    return null;
  }

  switch (parsed.kind) {
    case 'none':
      return { kind: 'none' };
    case 'gradient':
      return typeof parsed.name === 'string' ? { kind: 'gradient', name: parsed.name } : null;
    case 'color':
      return typeof parsed.color === 'string' ? { kind: 'color', color: parsed.color } : null;
    case 'image':
      return typeof parsed.id === 'string' ? { kind: 'image', id: parsed.id } : null;
    default:
      return null;
  }
}

/** Best effort: a preference is not worth surfacing an error over. */
export function writeStoredChoice(
  background: SceneBackground,
  store: BackgroundStore | null = browserStore(),
): void {
  if (!store) {
    return;
  }

  try {
    store.setItem(CHOICE_KEY, JSON.stringify(toStoredChoice(background)));
  } catch {
    // The library write already reports a full quota; repeating it here would
    // only interrupt the user twice for the same cause.
  }
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Turn a stored choice back into a drawable background. `null` means "nothing
 * drawable" - an unknown preset name, a background deleted from another tab, or
 * an image that no longer decodes - and the caller keeps whatever it had.
 *
 * The decoder is a parameter because every branch except the image one is pure,
 * and that is the branch tests do not want a browser for.
 */
export async function restoreBackground(
  choice: StoredChoice,
  library: readonly StoredBackground[],
  decode: (background: StoredBackground) => Promise<HTMLImageElement> = decodeBackground,
  decodeLibrary: (image: BackgroundLibraryImage) => Promise<HTMLImageElement> = decodeLibraryBackground,
): Promise<SceneBackground | null> {
  switch (choice.kind) {
    case 'none':
      return { kind: 'none' };
    case 'gradient': {
      const preset = BACKGROUND_PRESETS.find((candidate) => candidate.name === choice.name);
      return preset ? { kind: 'gradient', preset } : null;
    }
    case 'color':
      return HEX_COLOR.test(choice.color) ? { kind: 'color', color: choice.color } : null;
    case 'image': {
      const libraryImage = findLibraryImage(choice.id);

      if (libraryImage) {
        try {
          return {
            kind: 'image',
            id: choice.id,
            image: await decodeLibrary(libraryImage),
            name: libraryImage.name,
          };
        } catch {
          return null;
        }
      }

      const stored = library.find((background) => background.id === choice.id);

      if (!stored) {
        return null;
      }

      try {
        return { kind: 'image', id: stored.id, image: await decode(stored), name: stored.name };
      } catch {
        return null;
      }
    }
  }
}

/**
 * Decoding is not free and the gallery is clicked repeatedly, so the element is
 * kept per id. Every entry holds megabytes of decoded pixels, though, so only
 * the most recently used handful stay cached: the active background is still
 * referenced by React state and stays alive after leaving this cache.
 */
export const MAX_DECODED_BACKGROUNDS = 3;

const decoded = new Map<string, Promise<HTMLImageElement>>();

function decodeCached(key: string, src: string): Promise<HTMLImageElement> {
  const existing = decoded.get(key);

  if (existing) {
    // Refresh recency: Map iterates in insertion order, so the first key is
    // the least recently used.
    decoded.delete(key);
    decoded.set(key, existing);
    return existing;
  }

  const pending = loadImage(src);

  pending.catch(() => {
    if (decoded.get(key) === pending) decoded.delete(key);
  });
  decoded.set(key, pending);

  while (decoded.size > MAX_DECODED_BACKGROUNDS) {
    const oldest = decoded.keys().next().value;
    if (oldest === undefined) break;
    decoded.delete(oldest);
  }

  return pending;
}

export function decodeBackground(background: StoredBackground): Promise<HTMLImageElement> {
  return decodeCached(background.id, background.dataUrl);
}

export function decodeLibraryBackground(image: BackgroundLibraryImage): Promise<HTMLImageElement> {
  return decodeCached(libraryBackgroundId(image), image.full);
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

export function newBackgroundId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `bg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  );
}

/**
 * Read a file, cap its size and re-encode it. Object URLs are revoked as soon
 * as the pixels are on the canvas: the data URL is what gets kept.
 */
export async function storeBackgroundImage(file: File): Promise<StoredBackground> {
  if (!file.type.startsWith('image/')) {
    throw new Error('not an image');
  }

  const url = URL.createObjectURL(file);

  try {
    const image = await loadImage(url);
    const { width, height } = fitWithin(
      image.naturalWidth || image.width,
      image.naturalHeight || image.height,
      MAX_BACKGROUND_EDGE,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('no 2d context');
    }

    context.drawImage(image, 0, 0, width, height);

    // A browser that cannot encode WebP silently hands back a PNG data URL.
    // That is still valid - just heavier - and the quota check in
    // `writeBackgrounds` is what notices if it was too heavy.
    return {
      id: newBackgroundId(),
      name: file.name,
      dataUrl: canvas.toDataURL('image/webp', ENCODE_QUALITY),
      createdAt: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
