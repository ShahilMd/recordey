import { useEffect, useRef, useState } from 'react';
import {
  BACKGROUND_LIBRARY,
  getLibrarySwatches,
  libraryBackgroundId,
  type BackgroundLibraryImage,
} from '../core/composition/background-catalog';
import {
  MAX_BACKGROUNDS,
  decodeBackground,
  decodeLibraryBackground,
  rememberBackground,
  storeBackgroundImage,
  type StoredBackground,
} from '../core/composition/background-library';
import { BACKGROUND_PRESETS, type BackgroundSettings as Settings, type SceneBackground } from '../core/composition/scene-background';
import { Button } from './motion/button/base';
import { Drawer } from './motion/drawer';
import { BubbleSlider } from './motion/range-slider-bubble';
import { FluidSlider } from './motion/range-slider-fluid';

interface BackgroundSettingsProps {
  settings: Settings;
  disabled: boolean;
  /** Uploaded backgrounds, newest first, as they were persisted. */
  images: readonly StoredBackground[];
  onChange: (settings: Settings) => void;
  /** Returns false when the library could not be persisted. */
  onImagesChange: (images: StoredBackground[]) => boolean;
}

// The two tiles are drawn rather than typed: a picture with a plus is the
// upload, a palette on a disc is the colour. They match the shape of the
// gradient swatches beside them without repeating a label under each one.
const glyphs = {
  upload: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="3" />
      <path d="M3 16.5 8.5 11l4.5 4.5M14.5 13.5 17.5 10.5 21 14" />
      <circle cx="8.5" cy="9" r="1.1" />
      <path d="M18 3v4M16 5h4" />
    </>
  ),
  palette: (
    <>
      <path d="M12 21a9 9 0 1 1 9-9c0 2.2-1.7 3.2-3.6 3.2h-1.7a2 2 0 0 0-1.4 3.4c.5.7.4 1.6-.4 2.1A3.6 3.6 0 0 1 12 21Z" />
      <circle cx="8.2" cy="10.2" r="1" />
      <circle cx="12" cy="7.6" r="1" />
      <circle cx="15.8" cy="10.2" r="1" />
    </>
  ),
  library: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.1" />
      <path d="m21 14-4.5-4.5L7 20" />
    </>
  ),
  remove: <path d="m6 6 12 12M18 6 6 18" />,
} as const;

function Glyph({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {glyphs[name]}
    </svg>
  );
}

export function BackgroundSettings({
  settings,
  disabled,
  images,
  onChange,
  onImagesChange,
}: BackgroundSettingsProps) {
  const { background, blur, screenSize } = settings;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryBusyId, setLibraryBusyId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const latest = useRef({ settings, disabled, images, onChange, onImagesChange });

  useEffect(() => {
    latest.current = { settings, disabled, images, onChange, onImagesChange };
  }, [settings, disabled, images, onChange, onImagesChange]);

  useEffect(() => () => { requestId.current += 1; }, [disabled]);

  const select = (choice: SceneBackground) => {
    requestId.current += 1;
    setUploadError(null);
    onChange({ ...settings, background: choice });
  };

  /** Decode a stored entry, then make it the background. */
  const selectStored = async (stored: StoredBackground) => {
    const id = ++requestId.current;
    setUploadError(null);

    try {
      const image = await decodeBackground(stored);

      if (id !== requestId.current || latest.current.disabled) return;

      latest.current.onChange({
        ...latest.current.settings,
        background: { kind: 'image', id: stored.id, image, name: stored.name },
      });
    } catch {
      if (id === requestId.current) {
        setUploadError('Could not open this background. Upload it again if the file is gone.');
      }
    }
  };

  /** Decode a built-in library image, then make it the background. */
  const applyLibraryImage = async (image: BackgroundLibraryImage) => {
    const id = ++requestId.current;
    setUploadError(null);
    setLibraryBusyId(image.id);

    try {
      const decoded = await decodeLibraryBackground(image);

      if (id !== requestId.current || latest.current.disabled) return;

      latest.current.onChange({
        ...latest.current.settings,
        background: {
          kind: 'image',
          id: libraryBackgroundId(image),
          image: decoded,
          name: image.name,
        },
      });
      setLibraryOpen(false);
    } catch {
      if (id === requestId.current) {
        setUploadError('Could not open this background image.');
      }
    } finally {
      if (id === requestId.current) setLibraryBusyId(null);
    }
  };

  const upload = async (file: File) => {
    const id = ++requestId.current;
    setUploadError(null);
    setUploading(true);

    try {
      const stored = await storeBackgroundImage(file);

      if (id !== requestId.current) return;

      const current = latest.current;

      if (current.disabled) return;

      // Persist before selecting: the image is usable either way, but the user
      // should hear about it now if it will not be there next time.
      const saved = current.onImagesChange(rememberBackground(current.images, stored));
      const image = await decodeBackground(stored);

      if (id !== requestId.current || latest.current.disabled) return;

      latest.current.onChange({
        ...latest.current.settings,
        background: { kind: 'image', id: stored.id, image, name: stored.name },
      });

      if (!saved) {
        setUploadError('Browser storage is full, so this background is only kept until you reload.');
      }
    } catch {
      if (id === requestId.current) {
        setUploadError('Could not read this image. Choose a PNG, JPEG, or WebP file.');
      }
    } finally {
      if (id === requestId.current) setUploading(false);
    }
  };

  const removeStored = (stored: StoredBackground) => {
    requestId.current += 1;
    const current = latest.current;
    const saved = current.onImagesChange(
      current.images.filter((candidate) => candidate.id !== stored.id),
    );

    if (!saved) {
      setUploadError('Browser storage could not be updated. This background may return next time.');
    }

    if (current.settings.background.kind === 'image' && current.settings.background.id === stored.id) {
      current.onChange({ ...current.settings, background: { kind: 'none' } });
    }
  };

  const activeImageId = background.kind === 'image' ? background.id : null;
  const librarySwatches = getLibrarySwatches(activeImageId);

  return (
    <section className="rail-section" aria-labelledby="background-heading">
      <div className="panel-heading">
        <h2 id="background-heading">Background</h2>
        <Button
          variant="outline"
          size="sm"
          className="library-trigger"
          disabled={disabled}
          onClick={() => {
            setUploadError(null);
            setLibraryOpen(true);
          }}
        >
          <Glyph name="library" />
          Library
        </Button>
      </div>
      <fieldset className="webcam-fields" disabled={disabled}>
        <legend className="visually-hidden">Recording background</legend>
        <div className="background-swatches" role="group" aria-label="Background choices">
          <Button variant="ghost" className="background-swatch swatch-none" aria-label="No background"
            aria-pressed={background.kind === 'none'} title="No background" onClick={() => select({ kind: 'none' })}>
            <span aria-hidden="true">∅</span>
          </Button>

          {images.map((stored) => (
            <div className="background-image-swatch" key={stored.id}>
              <Button variant="ghost" className="background-swatch background-thumb" aria-label={stored.name}
                title={stored.name} aria-pressed={activeImageId === stored.id}
                style={{ backgroundImage: `url("${stored.dataUrl}")` }}
                onClick={() => void selectStored(stored)} />
              <Button variant="ghost" size="icon" className="background-thumb-remove"
                aria-label={`Remove ${stored.name}`} title={`Remove ${stored.name}`}
                onClick={() => removeStored(stored)}>
                <Glyph name="remove" />
              </Button>
            </div>
          ))}

          {librarySwatches.map((image) => {
            const id = libraryBackgroundId(image);
            return (
              <Button key={id} variant="ghost" className="background-swatch background-thumb"
                aria-label={image.name} title={image.name}
                aria-pressed={activeImageId === id}
                aria-busy={libraryBusyId === image.id}
                style={{ backgroundImage: `url("${image.thumb}")` }}
                onClick={() => void applyLibraryImage(image)} />
            );
          })}

          {BACKGROUND_PRESETS.map((preset) => (
            <Button key={preset.name} variant="ghost" className="background-swatch" aria-label={preset.name}
              title={preset.name} aria-pressed={background.kind === 'gradient' && background.preset === preset}
              style={{ background: `linear-gradient(to bottom right, ${preset.from}, ${preset.to})` }}
              onClick={() => select({ kind: 'gradient', preset })} />
          ))}

          {/* The two tools are cells in the same grid, so they are exactly as
              big as a swatch. Upload and colour are the last two - the list
              reads as "or make your own" without breaking the preset wall. */}
          <Button variant="ghost" className="background-swatch background-upload"
            aria-label="Upload a background image" aria-busy={uploading}
            title="Upload image" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <Glyph name="upload" />
          </Button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void upload(file);
            }} />

          {/* The colour input covers the whole tile, so the native picker opens
              from a click anywhere on it - the disc is decoration. */}
          <label className="background-swatch background-color"
            data-active={background.kind === 'color'} title="Solid colour">
            <input type="color" aria-label="Background colour"
              value={background.kind === 'color' ? background.color : '#4656af'}
              onChange={(event) => select({ kind: 'color', color: event.target.value })} />
            <span className="background-color-knob" aria-hidden="true"><Glyph name="palette" /></span>
          </label>
        </div>

        {images.length > 0 && (
          <p className="capture-hint">
            Saved in this browser · up to {MAX_BACKGROUNDS} images
          </p>
        )}
        {uploadError && <p className="capture-error" role="alert">{uploadError}</p>}
        {background.kind === 'image' && (
          <div className="blur-control">
            <span className="blur-control-label">
              Image blur
              <output>{blur}%</output>
            </span>
            {/* The fieldset disables form controls, not the track's pointer
                handlers, so the slider has to be told as well. */}
            <BubbleSlider
              aria-label="Image blur"
              format={(value) => `${value}%`}
              min={0}
              max={100}
              sound
              value={blur}
              disabled={disabled}
              onValueChange={(value) => onChange({ ...settings, blur: value })}
            />
          </div>
        )}
        {/* A 'none' background means the screen fills the frame: the slider then
            reads 100% and takes no input, matching what the renderer draws. */}
        <FluidSlider
          className="bg-[var(--layer-hover)]"
          label="Screen size"
          aria-label="Screen size"
          min={60}
          max={100}
          sound
          value={background.kind === 'none' ? 100 : screenSize}
          disabled={disabled || background.kind === 'none'}
          onValueChange={(size) => onChange({ ...settings, screenSize: size })}
        />
      </fieldset>

      <Drawer
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        side="right"
        ariaLabel="Background library"
        className="library-drawer"
      >
        <header className="library-drawer-header">
          <div>
            <h2>Background library</h2>
            <p className="capture-hint">
              {BACKGROUND_LIBRARY.length} images · choose one to use as your background
            </p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close library" title="Close"
            onClick={() => setLibraryOpen(false)}>
            <Glyph name="remove" />
          </Button>
        </header>

        {uploadError && <p className="capture-error" role="alert">{uploadError}</p>}

        <ul className="library-grid" aria-label="Library backgrounds">
          {BACKGROUND_LIBRARY.map((image) => {
            const id = libraryBackgroundId(image);
            return (
              <li key={image.id}>
                <Button
                  variant="ghost"
                  className="library-item"
                  title={image.name}
                  aria-pressed={activeImageId === id}
                  aria-busy={libraryBusyId === image.id}
                  disabled={libraryBusyId === image.id}
                  onClick={() => void applyLibraryImage(image)}
                >
                  <img src={image.thumb} alt="" loading="lazy" decoding="async" />
                  <span>{image.name}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      </Drawer>
    </section>
  );
}
