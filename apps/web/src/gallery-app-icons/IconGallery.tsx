import { avatarColors } from '../../../../packages/pixel-avatar/palette.ts'
import { pixelShapes } from '../lib/pixel-avatar/engine.ts'
import { CURATED_ICON_PRESETS, createRandomIconConfig } from './presets.ts'
import { NUSANTARA_ICON_PRESETS, SPRITE_ICON_PRESETS } from './sprites.ts'

import { newSeed } from './useIconStudio.ts'
import type { IconStudioModel } from './useIconStudio.ts'
import { IconCanvas } from './IconCanvas'

export function IconGallery({ studio }: { studio: IconStudioModel }) {
  const { selectedPresetId, setSelectedPresetId, setConfig, wildBatch, setWildBatch } = studio

  return (
    <>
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
    </>
  )
}
