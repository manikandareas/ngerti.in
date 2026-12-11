// Gallery of candidate color palettes: each one overrides the real token variables on a mock app.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion -- standalone design gallery entry */
import { Check, Copy, Hash, Search, Send } from 'lucide-react'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import { cssValue, cssVariable, hexToChannels, themes } from '../../../../packages/design-tokens/src/tokens.mjs'

import type { Theme } from '../../../../packages/design-tokens/src/tokens.mjs'

type Mode = 'light' | 'dark'

/** OKLCH → sRGB hex, so each palette is a few perceptual numbers instead of 40 hand-picked hexes. */
function oklch(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]

  return `#${linear
    .map((x) => {
      const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055

      return Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`.toUpperCase()
}

type Recipe = {
  id: string
  name: string
  note: string
  /** Hue and chroma of the neutral surfaces and text. */
  neutral: [hue: number, chroma: number]
  /** Hue and chroma of the action/link/focus accent. */
  accent: [hue: number, chroma: number]
}

const RECIPES: Recipe[] = [
  { id: 'stone-sage', name: 'Stone · Sage', note: 'Warm gray stone, muted green actions. Earthy and quiet.', neutral: [75, 0.006], accent: [150, 0.06] },
  { id: 'paper-slate', name: 'Paper · Slate', note: 'Off-white paper, dusty slate blue. Closest to today, softer.', neutral: [80, 0.008], accent: [245, 0.07] },
  { id: 'fog-teal', name: 'Fog · Teal', note: 'Cool fog gray, deep calm teal.', neutral: [220, 0.006], accent: [200, 0.065] },
  { id: 'sand-clay', name: 'Sand · Clay', note: 'Warm sand, muted terracotta. Cozy, editorial.', neutral: [70, 0.012], accent: [45, 0.08] },
  { id: 'mist-dusk', name: 'Mist · Dusk', note: 'Lavender-tinted gray, dusk indigo.', neutral: [285, 0.007], accent: [275, 0.07] },
  { id: 'linen-olive', name: 'Linen · Olive', note: 'Linen neutrals, soft olive. Natural, low-key.', neutral: [95, 0.01], accent: [115, 0.065] },
  { id: 'graphite', name: 'Graphite', note: 'Pure neutral, ink-black actions. No hue at all.', neutral: [0, 0], accent: [0, 0] },
  { id: 'ash-blue', name: 'Ash · Steel', note: 'Cool ash gray, steel blue. Crisp but calm.', neutral: [250, 0.008], accent: [250, 0.06] },
]

/** Calmer, lower-chroma status colors shared by every palette. */
const STATUS = { success: 155, warning: 75, danger: 22, attention: 45 }
const status = (l: number, c: number) =>
  Object.fromEntries(Object.entries(STATUS).map(([k, h]) => [`status.${k}`, oklch(l, c, h)]))

function build({ neutral: [nh, nc], accent: [ah, ac] }: Recipe): Record<Mode, Theme> {
  const n = (l: number, c = nc) => oklch(l, c, nh)
  const mono = ac === 0
  const accent = (l: number) => oklch(l, ac, ah)

  return {
    light: {
      'surface.canvas': n(0.945),
      'surface.sheet': n(0.99, nc / 2),
      'surface.raised': n(1, 0),
      'surface.sunken': n(0.93),
      'state.hover': { color: n(0.22), alpha: 0.06 },
      'state.selected': { color: n(0.22), alpha: 0.08 },
      'text.primary': n(0.22),
      'text.secondary': n(0.45),
      'text.tertiary': n(0.49),
      'text.inverse': '#FFFFFF',
      'text.onattention': '#FFFFFF',
      'text.link': mono ? n(0.3) : accent(0.47),
      'line.control': n(0.86),
      'line.focus': mono ? n(0.4) : accent(0.52),
      'line.active': n(0.65),
      'action.primary': mono ? n(0.26) : accent(0.5),
      ...status(0.5, 0.1),
      'data.1': mono ? n(0.4) : accent(0.52),
    },
    dark: {
      'surface.canvas': n(0.18),
      'surface.sheet': n(0.215),
      'surface.raised': n(0.28),
      'surface.sunken': n(0.245),
      'state.hover': { color: n(0.97), alpha: 0.06 },
      'state.selected': { color: n(0.97), alpha: 0.08 },
      'text.primary': n(0.965),
      'text.secondary': n(0.78),
      'text.tertiary': n(0.73),
      'text.inverse': mono ? n(0.18) : '#FFFFFF',
      'text.onattention': n(0.18),
      'text.link': mono ? n(0.88) : accent(0.8),
      'line.control': n(0.33),
      'line.focus': mono ? n(0.75) : accent(0.7),
      'line.active': n(0.5),
      'action.primary': mono ? n(0.93) : accent(0.5),
      ...status(0.8, 0.11),
      'data.1': mono ? n(0.8) : accent(0.8),
    },
  }
}

const CURRENT: Recipe = { id: 'current', name: 'Current', note: 'The tokens shipping today.', neutral: [0, 0], accent: [0, 0] }
const PALETTES = [
  { recipe: CURRENT, themes },
  ...RECIPES.map((recipe) => ({ recipe, themes: build(recipe) })),
]

function luminance(hex: string) {
  const [r, g, b] = hexToChannels(hex)
    .split(', ')
    .map((c) => {
      const s = Number(c) / 255

      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

/** The same AA rule tokens.test.mjs enforces: every text level on every surface ≥ 4.5:1. */
function worstContrast(theme: Theme) {
  let worst = Infinity

  for (const s of ['surface.canvas', 'surface.sheet', 'surface.raised', 'surface.sunken'])
    for (const t of ['text.primary', 'text.secondary', 'text.tertiary', 'text.link'])
      worst = Math.min(worst, contrast(theme[t] as string, theme[s] as string))

  return worst
}

const vars = (theme: Theme) =>
  Object.fromEntries(Object.entries(theme).map(([k, v]) => [cssVariable(k), cssValue(v)]))

/** A slice of the app: sidebar on canvas, conversation on sheet, a raised card, the composer. */
function Mock({ theme, mode }: { theme: Theme; mode: Mode }) {
  return (
    <div
      style={vars(theme)}
      className="flex h-[300px] overflow-hidden rounded-xl bg-surface-canvas text-[12px] text-primary"
      aria-label={`${mode} preview`}
    >
      <aside className="flex w-[130px] shrink-0 flex-col gap-0.5 p-2">
        <div className="mb-1 flex items-center gap-1.5 rounded-md border border-line-control px-2 py-1 text-tertiary">
          <Search size={11} /> Search
        </div>
        {['Inbox', 'Goals', 'Routine'].map((label, i) => (
          <div key={label} className={`flex items-center justify-between rounded-md px-2 py-1 ${i === 0 ? 'bg-state-selected' : ''}`}>
            {label}
            {i === 0 && <span className="rounded-full bg-status-attention px-1.5 text-[10px] text-onattention">3</span>}
          </div>
        ))}
        <div className="rounded-md bg-state-hover px-2 py-1 text-secondary">Hovered row</div>
        <div className="mt-2 px-2 text-[10px] uppercase tracking-wide text-tertiary">Groups</div>
        {['design', 'research'].map((g) => (
          <div key={g} className="flex items-center gap-1 px-2 py-1 text-secondary">
            <Hash size={11} /> {g}
          </div>
        ))}
      </aside>
      <main className="m-1.5 ml-0 flex flex-1 flex-col rounded-lg bg-surface-sheet">
        <div className="flex-1 space-y-2 overflow-hidden p-3">
          <div className="ml-auto w-fit max-w-[75%] rounded-lg bg-surface-sunken px-2.5 py-1.5">Can you summarize the launch plan?</div>
          <div className="text-secondary">
            Sure — the plan lives in <span className="text-link underline">Launch notes</span>. Three items are open.
          </div>
          <div className="rounded-lg bg-surface-raised p-2.5 shadow-sm">
            <div className="mb-1 font-medium">Weekly check</div>
            <div className="flex gap-2 text-[11px]">
              <span className="text-status-success">● Done</span>
              <span className="text-status-warning">● Waiting</span>
              <span className="text-status-danger">● Failed</span>
            </div>
            <div className="mt-2 flex h-1.5 gap-0.5">
              {[1, 0.7, 0.45, 0.25].map((o) => (
                <div key={o} className="flex-1 rounded-sm bg-data-1" style={{ opacity: o }} />
              ))}
            </div>
          </div>
        </div>
        <div className="m-2 flex items-center gap-2 rounded-lg border border-line-focus bg-surface-raised px-2.5 py-1.5">
          <span className="flex-1 text-tertiary">Message Ngertiin…</span>
          <button type="button" className="rounded-md border border-line-control px-2 py-0.5 text-secondary">Cancel</button>
          <button type="button" className="flex items-center gap-1 rounded-md bg-action-primary px-2 py-0.5 text-inverse">
            <Send size={11} /> Send
          </button>
        </div>
      </main>
    </div>
  )
}

const SWATCHES = ['surface.canvas', 'surface.sheet', 'surface.sunken', 'text.secondary', 'text.primary', 'action.primary', 'text.link']

function Swatches({ theme }: { theme: Theme }) {
  return (
    <div className="flex">
      {SWATCHES.map((k) => (
        <div key={k} title={`${k} ${theme[k] as string}`} className="h-5 flex-1 first:rounded-l last:rounded-r" style={{ background: theme[k] as string }} />
      ))}
    </div>
  )
}

/** Token object in tokens.mjs format, minus avatar tints which stay as they are. */
function snippet(t: Record<Mode, Theme>) {
  const block = (theme: Theme) =>
    Object.entries(theme)
      .map(([k, v]) => `    '${k}': ${typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v).replaceAll('"', "'")},`)
      .join('\n')

  return `  light: {\n${block(t.light)}\n  },\n  dark: {\n${block(t.dark)}\n  },`
}

function strip(theme: Theme): Theme {
  return Object.fromEntries(Object.entries(theme).filter(([k]) => !k.startsWith('avatar.')))
}

function Gallery() {
  const [picked, setPicked] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  return (
    <div className="min-h-screen bg-surface-canvas p-6 text-primary">
      <header className="mx-auto mb-6 max-w-[1280px]">
        <h1 className="text-xl font-semibold">Palette gallery</h1>
        <p className="mt-1 text-sm text-secondary">
          Neutral, calm candidates. Each preview overrides the real design-token variables. Pick one and copy its tokens.
        </p>
      </header>
      <div className="mx-auto grid max-w-[1280px] gap-5">
        {PALETTES.map(({ recipe, themes: t }) => {
          const worst = Math.min(worstContrast(t.light), worstContrast(t.dark))
          const isPicked = picked === recipe.id

          return (
            <section
              key={recipe.id}
              className={`rounded-2xl bg-surface-sheet p-4 ${isPicked ? 'ring-2 ring-line-focus' : ''}`}
            >
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-medium">{recipe.name}</h2>
                  <p className="text-sm text-secondary">{recipe.note}</p>
                </div>
                <span className={`text-xs ${worst >= 4.5 ? 'text-status-success' : 'text-status-danger'}`}>
                  min text contrast {worst.toFixed(2)}:1 {worst >= 4.5 ? '(AA)' : '(fails AA)'}
                </span>
                <button
                  type="button"
                  onClick={() => setPicked(isPicked ? null : recipe.id)}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-sm ${isPicked ? 'bg-action-primary text-inverse' : 'border border-line-control hover:bg-state-hover'}`}
                >
                  <Check size={14} /> {isPicked ? 'Picked' : 'Pick'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(snippet({ light: strip(t.light), dark: strip(t.dark) })).then(
                      () => setCopied(recipe.id),
                      () => setCopied(null),
                    )
                  }}
                  className="flex items-center gap-1 rounded-md border border-line-control px-2.5 py-1 text-sm hover:bg-state-hover"
                >
                  <Copy size={14} /> {copied === recipe.id ? 'Copied' : 'Copy tokens'}
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {(['light', 'dark'] as const).map((mode) => (
                  <div key={mode} className="space-y-1.5">
                    <Mock theme={t[mode]} mode={mode} />
                    <Swatches theme={t[mode]} />
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
)
