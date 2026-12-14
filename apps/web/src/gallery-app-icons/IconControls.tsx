import { avatarColors } from '../../../../packages/pixel-avatar/palette.ts'
import {
  pixelAccessories,
  pixelFaces,
  pixelShapes,
  randomPixelAvatar,
} from '../lib/pixel-avatar/engine.ts'
import { BACKDROP_PRESETS } from './presets.ts'
import type { IconBackdropStyle, IconFrameShape } from './presets.ts'

import { newSeed } from './useIconStudio.ts'
import type { IconStudioModel } from './useIconStudio.ts'

const BACKDROP_STYLES: Record<IconBackdropStyle, string> = {
  gradient: 'Soft Gradient',
  radial: 'Radial Glow',
  grid: 'Pixel Grid',
  solid: 'Solid',
}

const FRAME_SHAPES: Record<IconFrameShape, string> = {
  squircle: 'macOS Squircle',
  rounded: 'Rounded Tile',
  circle: 'Circle',
  none: 'No Frame',
}

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<T, string | { label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="ai-field">
      <legend>{label}</legend>
      <div className="ai-chips">
        {(Object.keys(options) as T[]).map((key) => {
          const opt = options[key]

          return (
            <button
              key={key}
              type="button"
              className="ai-chip"
              aria-pressed={key === value}
              onClick={() => onChange(key)}
            >
              {typeof opt === 'string' ? opt : opt.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function IconControls({ studio }: { studio: IconStudioModel }) {
  const { config, updateConfig, updateAvatar } = studio

  return (
    <>
      {/* Right: Customizer Panel */}
      <div className="ai-panel ai-controls">
        <div className="ai-group">
          <div className="ai-group-title">
            <span>1. Pixel Mascot</span>
            <button
              type="button"
              className="ai-chip"
              onClick={() => {
                const next = randomPixelAvatar(newSeed())

                updateAvatar({ ...next, blush: true, outline: true })
              }}
            >
              ⤨ Shuffle Mascot
            </button>
          </div>

          <Chips
            label="Shape"
            options={pixelShapes}
            value={config.avatar.shape}
            onChange={(shape) => updateAvatar({ shape })}
          />

          <fieldset className="ai-field">
            <legend>Mascot Color</legend>
            <div className="ai-swatches">
              {(Object.keys(avatarColors) as (keyof typeof avatarColors)[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="ai-swatch"
                  aria-pressed={key === config.avatar.color}
                  title={avatarColors[key].label}
                  aria-label={avatarColors[key].label}
                  style={{
                    background: avatarColors[key].base,
                    borderColor: avatarColors[key].shade,
                  }}
                  onClick={() => updateAvatar({ color: key })}
                />
              ))}
            </div>
          </fieldset>

          <Chips
            label="Face Expression"
            options={pixelFaces}
            value={config.avatar.face}
            onChange={(face) => updateAvatar({ face })}
          />

          <Chips
            label="Accessory"
            options={pixelAccessories}
            value={config.avatar.accessory}
            onChange={(accessory) => updateAvatar({ accessory })}
          />

          <fieldset className="ai-field">
            <legend>Mascot Details</legend>
            <div className="ai-chips">
              <button
                type="button"
                className="ai-chip"
                aria-pressed={config.avatar.blush}
                onClick={() => updateAvatar({ blush: !config.avatar.blush })}
              >
                Blush Cheeks
              </button>
              <button
                type="button"
                className="ai-chip"
                aria-pressed={config.avatar.outline}
                onClick={() => updateAvatar({ outline: !config.avatar.outline })}
              >
                Crisp Outline
              </button>
            </div>
          </fieldset>
        </div>

        <div className="ai-group">
          <div className="ai-group-title">
            <span>2. Icon Tile &amp; Finish</span>
          </div>

          <fieldset className="ai-field">
            <legend>Tile Backdrop</legend>
            <div className="ai-swatches">
              {BACKDROP_PRESETS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`ai-swatch ${b.id === 'transparent' ? 'ai-swatch-transparent' : ''}`}
                  aria-pressed={config.backdropId === b.id}
                  title={b.label}
                  aria-label={b.label}
                  style={
                    b.id === 'transparent'
                      ? undefined
                      : {
                          background: `linear-gradient(180deg, ${b.bg}, ${b.bg2})`,
                          borderColor: b.dark ? 'rgba(255,255,255,0.22)' : 'rgba(24,20,16,0.16)',
                        }
                  }
                  onClick={() => updateConfig({ backdropId: b.id })}
                />
              ))}
            </div>
          </fieldset>

          <Chips
            label="Backdrop Style"
            options={BACKDROP_STYLES}
            value={config.backdropStyle}
            onChange={(backdropStyle) => updateConfig({ backdropStyle })}
          />

          <Chips
            label="Frame Shape"
            options={FRAME_SHAPES}
            value={config.frame}
            onChange={(frame) => updateConfig({ frame })}
          />

          <div className="ai-sliders">
            <label className="ai-slider-field">
              <span className="ai-slider-head">
                <span>Mascot Scale</span>
                <span>{Math.round(config.scale * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.68}
                max={1.04}
                step={0.02}
                value={config.scale}
                onChange={(e) => updateConfig({ scale: Number(e.target.value) })}
              />
            </label>

            <label className="ai-slider-field">
              <span className="ai-slider-head">
                <span>Vertical Offset</span>
                <span>{config.offsetY > 0 ? `+${config.offsetY}%` : `${config.offsetY}%`}</span>
              </span>
              <input
                type="range"
                min={-10}
                max={10}
                step={1}
                value={config.offsetY}
                onChange={(e) => updateConfig({ offsetY: Number(e.target.value) })}
              />
            </label>
          </div>

          <fieldset className="ai-field">
            <legend>Surface Polish</legend>
            <div className="ai-chips">
              <button
                type="button"
                className="ai-chip"
                aria-pressed={config.shadow}
                onClick={() => updateConfig({ shadow: !config.shadow })}
              >
                Ground Shadow
              </button>
              <button
                type="button"
                className="ai-chip"
                aria-pressed={config.gloss}
                onClick={() => updateConfig({ gloss: !config.gloss })}
              >
                Top Sheen
              </button>
            </div>
          </fieldset>
        </div>
      </div>
    </>
  )
}
