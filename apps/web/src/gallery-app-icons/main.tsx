import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { avatarColors } from '../../../../packages/pixel-avatar/palette.ts'
import { encodePixelAvatar } from '../../../../packages/pixel-avatar/recipe.ts'
import {

  pixelAccessories,
  pixelFaces,
  pixelShapes,
  randomPixelAvatar
} from '../lib/pixel-avatar/engine.ts'
import type {PixelAvatar} from '../lib/pixel-avatar/engine.ts';
import {
  BACKDROP_PRESETS,
  CURATED_ICON_PRESETS,
  createRandomIconConfig



} from './presets.ts'
import type {IconBackdropStyle, IconConfig, IconFrameShape} from './presets.ts';
import { NUSANTARA_ICON_PRESETS, SPRITE_ICON_PRESETS } from './sprites.ts'
import {
  downloadIconPng,
  downloadIconSvg,
  renderIconDataUrl,
  renderIconToCanvas

} from './renderer.ts'
import type {RenderIconOptions} from './renderer.ts';

import './app-icons.css'

const newSeed = () => Math.random().toString(36).slice(2, 10)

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

function IconCanvas({
  config,
  displaySize,
  renderSize = displaySize * 2,
  frameOverride,
  outerShadow,
  label,
}: {
  config: IconConfig
  displaySize: number
  renderSize?: number
  frameOverride?: IconConfig['frame']
  outerShadow?: boolean
  label?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!ref.current) return
    const opts: RenderIconOptions = { frameOverride, outerShadow }

    renderIconToCanvas(ref.current, config, renderSize, opts)
  }, [config, renderSize, frameOverride, outerShadow])

  return (
    <canvas
      ref={ref}
      className="ai-canvas-crisp"
      style={{ width: displaySize, height: displaySize }}
      role="img"
      aria-label={label ?? `${config.avatar.name} app icon`}
    />
  )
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

function AppIconStudio() {
  const [studioTheme, setStudioTheme] = useState<'dark' | 'light'>('dark')
  const [stageSurface, setStageSurface] = useState<'wallpaper' | 'dark' | 'light'>('wallpaper')
  const [liveFavicon, setLiveFavicon] = useState(true)
  const [selectedPresetId, setSelectedPresetId] = useState<string>(CURATED_ICON_PRESETS[0]!.id)
  const [config, setConfig] = useState<IconConfig>(() => CURATED_ICON_PRESETS[0]!.config)
  const [wildBatch, setWildBatch] = useState<IconConfig[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.studioTheme = studioTheme
  }, [studioTheme])

  // Live-update this browser tab's favicon so you can judge real 16×16 legibility immediately
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')

    if (!link) return
    if (!liveFavicon) {
      link.href = '/ngertiin.png'

      return
    }
    link.href = renderIconDataUrl(config, 64, {
      frameOverride: config.frame === 'none' ? 'none' : 'rounded',
    })
  }, [config, liveFavicon])

  const updateConfig = (patch: Partial<IconConfig>) => {
    setSelectedPresetId('custom')
    setConfig((prev) => ({ ...prev, ...patch }))
  }

  const updateAvatar = (patch: Partial<PixelAvatar>) => {
    setSelectedPresetId('custom')
    // Editing the mascot switches a hand-drawn sprite back to the avatar engine
    setConfig((prev) => ({ ...prev, sprite: undefined, avatar: { ...prev.avatar, ...patch } }))
  }

  const slug = (config.avatar.name || 'ngertiin').toLowerCase().replace(/[^a-z0-9]+/g, '-')

  const handleCopyRecipe = async () => {
    const payload = {
      recipe: encodePixelAvatar(config.avatar),
      sprite: config.sprite,
      icon: {
        backdropId: config.backdropId,
        backdropStyle: config.backdropStyle,
        frame: config.frame,
        scale: config.scale,
        offsetY: config.offsetY,
        shadow: config.shadow,
        gloss: config.gloss,
      },
    }

    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in some contexts
    }
  }

  return (
    <main className="ai-page">
      <header className="ai-header">
        <div className="ai-header-copy">
          <h1>Ngertiin App Icon &amp; Favicon Studio</h1>
          <p>
            Prototype desktop app icons, macOS dock tiles, and browser favicons using the live
            pixel-avatar engine. Pick a curated concept or mix your own mascot below.
          </p>
        </div>
        <div className="ai-header-actions">
          <button
            type="button"
            className="ai-btn"
            aria-pressed={liveFavicon}
            onClick={() => setLiveFavicon((v) => !v)}
          >
            {liveFavicon ? '● Live Tab Favicon On' : '○ Live Tab Favicon Off'}
          </button>
          <button
            type="button"
            className="ai-btn"
            onClick={() => setStudioTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {studioTheme === 'dark' ? '☀ Light Studio' : '☾ Dark Studio'}
          </button>
        </div>
      </header>

      {/* Curated Cutest Concepts */}
      <section className="ai-gallery-section" aria-label="Curated icon concepts">
        <div className="ai-section-head">
          <div>
            <h2>Curated Mascot Concepts</h2>
            <span className="ai-section-sub">
              16 hand-picked pixel-avatar combinations tuned for desktop &amp; favicon silhouette
            </span>
          </div>
          <div className="ai-header-actions">
            <button
              type="button"
              className="ai-btn"
              onClick={() =>
                setWildBatch(Array.from({ length: 8 }, () => createRandomIconConfig(newSeed())))
              }
            >
              ⤨ Generate 8 Wild Combos
            </button>
            {wildBatch.length > 0 && (
              <button type="button" className="ai-btn" onClick={() => setWildBatch([])}>
                Clear Wild
              </button>
            )}
          </div>
        </div>

        <div className="ai-gallery-grid">
          {CURATED_ICON_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="ai-preset-card"
              aria-pressed={selectedPresetId === preset.id}
              onClick={() => {
                setSelectedPresetId(preset.id)
                setConfig(preset.config)
              }}
            >
              <span className="ai-preset-badge">{preset.badge}</span>
              <IconCanvas
                config={preset.config}
                displaySize={84}
                renderSize={192}
                outerShadow
                label={preset.title}
              />
              <span className="ai-preset-title">{preset.title}</span>
              <span className="ai-preset-meta">
                {pixelShapes[preset.config.avatar.shape].label} ·{' '}
                {avatarColors[preset.config.avatar.color].label}
              </span>
            </button>
          ))}
        </div>

        {wildBatch.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="ai-section-head">
              <span className="ai-section-sub">Randomly rolled wild combinations</span>
            </div>
            <div className="ai-gallery-grid">
              {wildBatch.map((item, idx) => {
                const wildId = `wild-${idx}-${item.avatar.seed}`

                return (
                  <button
                    key={wildId}
                    type="button"
                    className="ai-preset-card"
                    aria-pressed={selectedPresetId === wildId}
                    onClick={() => {
                      setSelectedPresetId(wildId)
                      setConfig(item)
                    }}
                  >
                    <span className="ai-preset-badge">Wild</span>
                    <IconCanvas
                      config={item}
                      displaySize={84}
                      renderSize={192}
                      outerShadow
                      label={item.avatar.name}
                    />
                    <span className="ai-preset-title">{item.avatar.name}</span>
                    <span className="ai-preset-meta">
                      {pixelShapes[item.avatar.shape].label} ·{' '}
                      {avatarColors[item.avatar.color].label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </section>

      {/* Hand-drawn sprites, independent of the avatar engine */}
      {[
        {
          title: 'Hand-drawn Pixel Sprites',
          sub: 'chunky 16×16 originals drawn outside the avatar engine',
          presets: SPRITE_ICON_PRESETS,
        },
        {
          title: 'Nusantara Pixel Sprites',
          sub: 'Indonesian-inspired mascots: peci, blangkon, ondel-ondel, tumpeng & more',
          presets: NUSANTARA_ICON_PRESETS,
        },
      ].map((group) => (
        <section key={group.title} className="ai-gallery-section" aria-label={group.title}>
          <div className="ai-section-head">
            <div>
              <h2>{group.title}</h2>
              <span className="ai-section-sub">
                {group.presets.length} {group.sub}
              </span>
            </div>
          </div>
          <div className="ai-gallery-grid">
            {group.presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="ai-preset-card"
                aria-pressed={selectedPresetId === preset.id}
                onClick={() => {
                  setSelectedPresetId(preset.id)
                  setConfig(preset.config)
                }}
              >
                <span className="ai-preset-badge">{preset.badge}</span>
                <IconCanvas
                  config={preset.config}
                  displaySize={84}
                  renderSize={192}
                  outerShadow
                  label={preset.title}
                />
                <span className="ai-preset-title">{preset.title}</span>
                <span className="ai-preset-meta">{preset.tagline}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {/* Main Studio Workbench */}
      <section className="ai-workbench" aria-label="Icon Studio Workbench">
        {/* Left: Live Context Previews */}
        <div className="ai-preview-stack">
          <div className="ai-hero-stage" data-surface={stageSurface}>
            <div className="ai-stage-topbar">
              <span className="ai-stage-label">
                {config.sprite
                  ? `${config.avatar.name} · Hand-drawn sprite`
                  : `${config.avatar.name} · ${pixelShapes[config.avatar.shape].label} (${avatarColors[config.avatar.color].label})`}
              </span>
              <div className="ai-surface-pills" role="group" aria-label="Stage surface">
                {(['wallpaper', 'dark', 'light'] as const).map((surf) => (
                  <button
                    key={surf}
                    type="button"
                    aria-pressed={stageSurface === surf}
                    onClick={() => setStageSurface(surf)}
                  >
                    {surf[0]!.toUpperCase() + surf.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <IconCanvas
              config={config}
              displaySize={216}
              renderSize={512}
              outerShadow
              label="Large app icon preview"
            />

            <div className="ai-export-row">
              <button
                type="button"
                className="ai-btn ai-btn-primary"
                onClick={() =>
                  downloadIconPng(config, 1024, `ngertiin-icon-${slug}-1024.png`, {
                    frameOverride: 'squircle',
                  })
                }
              >
                ↓ macOS 1024px PNG
              </button>
              <button
                type="button"
                className="ai-btn"
                onClick={() =>
                  downloadIconPng(config, 180, `apple-touch-icon-${slug}.png`, {
                    frameOverride: 'rounded',
                  })
                }
              >
                ↓ Touch 180px
              </button>
              <button
                type="button"
                className="ai-btn"
                onClick={() =>
                  downloadIconPng(config, 32, `favicon-${slug}-32.png`, {
                    frameOverride: config.frame === 'none' ? 'none' : 'rounded',
                  })
                }
              >
                ↓ Favicon 32px
              </button>
              <button
                type="button"
                className="ai-btn"
                onClick={() => downloadIconSvg(config, `ngertiin-icon-${slug}.svg`)}
              >
                ↓ Crisp SVG
              </button>
              <button type="button" className="ai-btn" onClick={handleCopyRecipe}>
                {copied ? '✓ Copied!' : 'Copy Recipe'}
              </button>
            </div>
          </div>

          {/* macOS Dock Context */}
          <div className="ai-context-card">
            <div className="ai-context-title">
              <span>macOS Dock Preview</span>
              <span>Hover icons</span>
            </div>
            <div className="ai-dock-scene" data-dock-light={stageSurface === 'light'}>
              <div className="ai-dock-bar">
                <div className="ai-dock-item">
                  <div
                    className="ai-dock-placeholder"
                    style={{ background: 'linear-gradient(180deg,#52b6ff,#2674e8)' }}
                  >
                    ☺
                  </div>
                  <span className="ai-dock-dot" />
                </div>
                <div className="ai-dock-item">
                  <div
                    className="ai-dock-placeholder"
                    style={{ background: 'linear-gradient(180deg,#2c2e38,#16171d)' }}
                  >
                    &gt;_
                  </div>
                  <span className="ai-dock-dot" />
                </div>
                <div className="ai-dock-item" title="Ngertiin">
                  <IconCanvas
                    config={config}
                    displaySize={58}
                    renderSize={128}
                    frameOverride="squircle"
                    outerShadow
                    label="Ngertiin in macOS Dock"
                  />
                  <span className="ai-dock-dot" />
                </div>
                <div className="ai-dock-item">
                  <div
                    className="ai-dock-placeholder"
                    style={{
                      background: 'linear-gradient(180deg,#ffe066,#f2b705)',
                      color: '#3b2b00',
                    }}
                  >
                    ✎
                  </div>
                  <span className="ai-dock-dot" style={{ opacity: 0 }} />
                </div>
                <div className="ai-dock-sep" />
                <div className="ai-dock-item">
                  <div
                    className="ai-dock-placeholder"
                    style={{ background: 'linear-gradient(180deg,#8b93a8,#5d6478)' }}
                  >
                    ⚙
                  </div>
                  <span className="ai-dock-dot" style={{ opacity: 0 }} />
                </div>
              </div>
            </div>
          </div>

          {/* Browser Tab & Favicon Context */}
          <div className="ai-context-card">
            <div className="ai-context-title">
              <span>Browser Tab &amp; Favicon (16×16)</span>
              <span>Dark &amp; Light Chrome</span>
            </div>
            <div className="ai-browser-stack">
              <div className="ai-browser-bar">
                <div className="ai-traffic">
                  <span style={{ background: '#ff5f57' }} />
                  <span style={{ background: '#febc2e' }} />
                  <span style={{ background: '#28c840' }} />
                </div>
                <div className="ai-tab">
                  <IconCanvas
                    config={config}
                    displaySize={16}
                    renderSize={32}
                    frameOverride={config.frame === 'none' ? 'none' : 'rounded'}
                    label="Dark tab favicon"
                  />
                  <span>Ngertiin</span>
                </div>
                <div className="ai-tab is-inactive">
                  <span>Docs · API</span>
                </div>
              </div>

              <div className="ai-browser-bar is-light">
                <div className="ai-traffic">
                  <span style={{ background: '#ff5f57' }} />
                  <span style={{ background: '#febc2e' }} />
                  <span style={{ background: '#28c840' }} />
                </div>
                <div className="ai-tab">
                  <IconCanvas
                    config={config}
                    displaySize={16}
                    renderSize={32}
                    frameOverride={config.frame === 'none' ? 'none' : 'rounded'}
                    label="Light tab favicon"
                  />
                  <span>Ngertiin — Workspace</span>
                </div>
                <div className="ai-tab is-inactive">
                  <span>GitHub</span>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-size Legibility Ladder */}
          <div className="ai-context-card">
            <div className="ai-context-title">
              <span>Scale &amp; Legibility Ladder</span>
              <span>Desktop · PWA · Favicon</span>
            </div>
            <div className="ai-size-ladder">
              {(
                [
                  { size: 96, tag: '128 / 96px', frame: config.frame },
                  { size: 64, tag: '64px', frame: config.frame },
                  { size: 48, tag: '48px', frame: config.frame },
                  {
                    size: 32,
                    tag: '32px',
                    frame: config.frame === 'none' ? 'none' : 'rounded',
                  },
                  {
                    size: 16,
                    tag: '16px',
                    frame: config.frame === 'none' ? 'none' : 'rounded',
                  },
                ] satisfies { size: number; tag: string; frame: IconFrameShape }[]
              ).map((step) => (
                <div key={step.tag} className="ai-size-step">
                  <IconCanvas
                    config={config}
                    displaySize={step.size}
                    renderSize={Math.max(step.size * 2, 32)}
                    frameOverride={step.frame}
                    outerShadow={step.size >= 48}
                    label={`${step.tag} preview`}
                  />
                  <span>{step.tag}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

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
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppIconStudio />
  </StrictMode>,
)
