import { avatarColors } from '../../../../packages/pixel-avatar/palette.ts'
import { pixelShapes } from '../lib/pixel-avatar/engine.ts'
import type { IconFrameShape } from './presets.ts'
import { downloadIconPng, downloadIconSvg } from './renderer.ts'

import type { IconStudioModel } from './useIconStudio.ts'
import { IconCanvas } from './IconCanvas'

export function IconPreviews({ studio }: { studio: IconStudioModel }) {
  const { stageSurface, setStageSurface, config, copied, slug, handleCopyRecipe } = studio

  return (
    <>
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
            <button type="button" className="ai-btn" onClick={() => void handleCopyRecipe()}>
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
    </>
  )
}
