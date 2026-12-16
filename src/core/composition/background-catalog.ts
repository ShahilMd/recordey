import { BACKGROUND_LIBRARY_IMAGES } from './background-catalog.generated.ts';

/**
 * Built-in backgrounds that ship with the app. Their pixels are served as
 * static WebP files from `public/library/` (see
 * `scripts/build-background-library.mjs`); unlike uploads they never touch
 * localStorage, so a choice only has to remember which id was picked.
 */
export interface BackgroundLibraryImage {
  id: string;
  /** Original file name without extension, shown in the picker. */
  name: string;
  /** Small 480x300 crop for the swatch grid and library picker. */
  thumb: string;
  /** Full background, long edge capped at 1600px. */
  full: string;
}

export const BACKGROUND_LIBRARY: readonly BackgroundLibraryImage[] = BACKGROUND_LIBRARY_IMAGES;

/**
 * The two library images that sit directly in the background swatch grid, so
 * the list shows real photographic backgrounds without opening the library.
 */
export const FEATURED_LIBRARY_IDS = ['bloomhaze-008', 'curtains-001'] as const;

export const FEATURED_LIBRARY: readonly BackgroundLibraryImage[] = FEATURED_LIBRARY_IDS
  .map((id) => BACKGROUND_LIBRARY.find((image) => image.id === id))
  .filter((image): image is BackgroundLibraryImage => image !== undefined);

/**
 * Ids of library backgrounds carry a prefix, so they can never collide with a
 * generated upload id and can be told apart in one saved choice.
 */
const LIBRARY_ID_PREFIX = 'library:';

export function libraryBackgroundId(image: BackgroundLibraryImage): string {
  return `${LIBRARY_ID_PREFIX}${image.id}`;
}

export function findLibraryImage(backgroundId: string): BackgroundLibraryImage | null {
  if (!backgroundId.startsWith(LIBRARY_ID_PREFIX)) {
    return null;
  }

  const id = backgroundId.slice(LIBRARY_ID_PREFIX.length);

  return BACKGROUND_LIBRARY.find((image) => image.id === id) ?? null;
}

/**
 * What the swatch grid shows: the featured pair plus the active library pick
 * when it is not one of them, so a choice made in the library is visible in
 * the list too.
 */
export function getLibrarySwatches(activeBackgroundId: string | null): BackgroundLibraryImage[] {
  const active = activeBackgroundId ? findLibraryImage(activeBackgroundId) : null;

  if (active && !FEATURED_LIBRARY.some((image) => image.id === active.id)) {
    return [...FEATURED_LIBRARY, active];
  }

  return [...FEATURED_LIBRARY];
}
