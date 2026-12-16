export const BACKGROUND_PRESETS = [
  { name: 'Peach', from: '#fa9d81', to: '#f66b8b' },
  { name: 'Lagoon', from: '#176e89', to: '#90dcd8' },
  { name: 'Iris', from: '#4738ac', to: '#979af7' },
  { name: 'Fern', from: '#21574a', to: '#91b876' },
  { name: 'Midnight', from: '#121b31', to: '#334a68' },
  { name: 'Rose', from: '#ed89ac', to: '#f5c4ee' },
  { name: 'Honey', from: '#fff0a6', to: '#ecaa38' },
  { name: 'Meadow', from: '#178a76', to: '#8fcd4d' },
  { name: 'Lavender', from: '#7d61ac', to: '#e9bcdf' },
  { name: 'Slate', from: '#43475c', to: '#8b9bb1' },
  { name: 'Dawn', from: '#4199c6', to: '#c877ba' },
] as const;

type BackgroundPreset = typeof BACKGROUND_PRESETS[number];

export type SceneBackground =
  | { kind: 'none' }
  | { kind: 'gradient'; preset: BackgroundPreset }
  | { kind: 'color'; color: string }
  /** `id` points at an uploaded entry in the stored library, or at a built-in
   * library image (`library:<slug>`), so the picker can tell which swatch is
   * active and reloads can find the same pixels again. */
  | { kind: 'image'; id: string; image: HTMLImageElement; name: string };

export interface BackgroundSettings {
  background: SceneBackground;
  screenSize: number;
  blur: number;
}

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  background: { kind: 'none' },
  screenSize: 86,
  blur: 0,
};
