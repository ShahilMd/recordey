import { FloatingCameraButton } from './floating-camera-button';
import { Button } from './motion/button/base';
import { FluidSlider } from './motion/range-slider-fluid';
import {
  MorphSelect,
  MorphSelectContent,
  MorphSelectItem,
  MorphSelectTrigger,
  MorphSelectValue,
} from './motion/select-morph';
import { DEFAULT_WEBCAM_LAYOUT, type WebcamLayout } from '../core/composition/scene-renderer';

interface WebcamSettingsProps {
  layout: WebcamLayout;
  disabled: boolean;
  cameraStream: MediaStream | null;
  onChange: (layout: WebcamLayout) => void;
}

const shapes: { value: WebcamLayout['shape']; label: string }[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'square', label: 'Rounded square' },
  { value: 'wide', label: 'Wide' },
];

const positions: { value: WebcamLayout['position']; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
];

export function WebcamSettings({ layout, disabled, cameraStream, onChange }: WebcamSettingsProps) {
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
          {shapes.map(({ value, label }) => (
            <Button key={value} variant="ghost" aria-pressed={layout.shape === value}
              onClick={() => onChange({ ...layout, shape: value })}>
              <i data-shape={value} aria-hidden="true" />{label}
            </Button>
          ))}
        </div>
        <label className="webcam-field">
          <span>Position</span>
          <MorphSelect
            className="webcam-select"
            value={layout.position}
            onValueChange={(value) =>
              onChange({ ...layout, position: value as WebcamLayout['position'] })
            }
          >
            <MorphSelectTrigger>
              <MorphSelectValue />
            </MorphSelectTrigger>
            <MorphSelectContent>
              {positions.map(({ value, label }) => (
                <MorphSelectItem key={value} value={value}>
                  {label}
                </MorphSelectItem>
              ))}
            </MorphSelectContent>
          </MorphSelect>
        </label>
        <FluidSlider
          className="bg-[var(--layer-hover)]"
          label="Size"
          aria-label="Webcam size"
          min={12}
          max={38}
          sound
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
      {cameraStream && (
        <FloatingCameraButton key={cameraStream.id} cameraStream={cameraStream} />
      )}
    </section>
  );
}
