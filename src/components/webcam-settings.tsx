import { useSyncExternalStore } from 'react';
import type { WebcamLayoutStore } from '../core/composition/webcam-layout-store';
import { Circle, RectangleHorizontal, Square, type LucideIcon } from "lucide-react";
import { Button } from './motion/button/base';
import { FluidSlider } from './motion/range-slider-fluid';
import { DEFAULT_WEBCAM_LAYOUT, type WebcamLayout } from '../core/composition/scene-renderer';

interface WebcamSettingsProps {
  layoutStore: WebcamLayoutStore;
  disabled: boolean;
  cameraStream: MediaStream | null;
}

const shapes: { value: WebcamLayout['shape']; label: string; icon: LucideIcon }[] = [
  { value: 'circle', label: 'Circle', icon: Circle },
  { value: 'square', label: 'Rectangle', icon: Square },
  { value: 'wide', label: 'Wide', icon: RectangleHorizontal },
];

const positions: { value: WebcamLayout['position']; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
];

export function WebcamSettings({ layoutStore, disabled, cameraStream }: WebcamSettingsProps) {
  const layout = useSyncExternalStore(layoutStore.subscribe, layoutStore.getSnapshot);
  const onChange = layoutStore.setLayout;

  return (
    <section className="rail-section" aria-labelledby="webcam-heading">
      <div className="panel-heading">
        <h2 id="webcam-heading">Webcam layout</h2>
        <Button variant="ghost" size="sm" className="text-button" disabled={disabled}
          onClick={() => onChange(DEFAULT_WEBCAM_LAYOUT)}>Reset</Button>
      </div>
      <fieldset className="webcam-fields" disabled={disabled}>
        <legend className="visually-hidden">Appearance in the recording</legend>
        <div className="shape-options" role="group" aria-label="Webcam shape">
          {shapes.map(({ value, label, icon: Icon }) => (
            <Button key={value} variant="ghost" aria-pressed={layout.shape === value}
              onClick={() => onChange({ ...layout, shape: value })}>
              <Icon aria-hidden="true" />{label}
            </Button>
          ))}
        </div>
        <div className="webcam-position">
          <div className="webcam-corners" role="group" aria-label="Webcam position">
            {positions.map(({ value, label }) => (
              <button key={value} type="button" aria-label={label} title={label}
                aria-pressed={!layout.offset && layout.position === value}
                onClick={() => onChange({ ...layout, position: value, offset: undefined })} />
            ))}
          </div>
          <div>
            <span>Position</span>
            <p>{layout.offset ? 'Custom' : positions.find(({ value }) => value === layout.position)?.label}</p>
            {cameraStream && !disabled && <span>Drag the webcam in the preview.</span>}
          </div>
        </div>
        <FluidSlider
          className="bg-[var(--layer-hover)]"
          label="Size"
          aria-label="Webcam size"
          min={12}
          max={38}
          immediate
          value={layout.size}
          disabled={disabled}
          onValueChange={(size) => onChange({ ...layout, size })}
        />
        <label className="webcam-field">
          <span>Name label</span>
          <input type="text" value={layout.label} maxLength={24} placeholder="Optional"
            onChange={(event) => onChange({ ...layout, label: event.target.value })} />
        </label>
      </fieldset>

    </section>
  );
}
