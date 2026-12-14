/* eslint-disable react-refresh/only-export-components -- standalone gallery entry */
import { QueryClientProvider } from '@tanstack/react-query'
import { Check, Copy, Moon, Sun } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { DM, GROUP, TASK, USER, installFixtures } from '../gallery-secondary-sidebar/fixtures'
import '@fortawesome/fontawesome-svg-core/styles.css'
import '../index.css'
import { cssValue, cssVariable, themes } from '../../../../packages/design-tokens/src/tokens.mjs'
import { Button } from '../components/ui/button'
import { ToastProvider } from '../components/ui/ToastProvider'
import { toast } from '../components/ui/toast'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { ThemeContext } from '../hooks/useTheme'
import { queryClient } from '../lib/query/client'
import { comparisons, monochromes, ratios, snippet  } from './palettes'
import type {Mode} from './palettes';
import { Workspace } from './Workspace'

installFixtures()
document.documentElement.classList.add('web-shell')
queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })

const scenes = [
  [DM, 'Direct message'],
  [GROUP, 'Group chat'],
  [TASK, 'Task'],
] as const

function Gallery() {
  const [palette, setPalette] = useState(monochromes[0])
  const [session, select] = useState<string>(DM)
  const [mode, setMode] = useState<Mode>('light')
  const [copied, setCopied] = useState('')
  const theme = palette[mode]
  const scores = ratios(theme)
  const worst = Math.min(...Object.values(scores))

  // Root variables also reach the app's legacy aliases, menus and dialogs rendered in portals.
  useLayoutEffect(() => {
    const html = document.documentElement

    html.classList.toggle('light', mode === 'light')
    if (theme === themes[mode]) return
    for (const [key, value] of Object.entries(theme))
      html.style.setProperty(cssVariable(key), cssValue(value))

    return () => {
      for (const key of Object.keys(theme)) html.style.removeProperty(cssVariable(key))
    }
  }, [mode, theme])

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet(palette))
      setCopied(palette.name)
      window.setTimeout(() => setCopied(''), 1800)
    } catch {
      toast.error('Unable to copy tokens')
    }
  }

  return (
    <ThemeContext.Provider
      value={{
        preference: mode,
        resolved: mode,
        setPreference: (next) => {
          if (next !== 'system') setMode(next)
        },
      }}
    >
      <ToastProvider>
        <div className="h-screen overflow-y-auto bg-surface-sheet text-primary">
          <section className="flex h-screen min-h-[530px] flex-col">
            <header className="flex flex-wrap items-center gap-3 border-b border-line-control/60 px-4 py-3 text-[13px]">
              <h1 className="mr-2 flex items-center gap-2 font-semibold">
                <img alt="" src="/ngertiin.png" className="size-6" /> Palette gallery
              </h1>
              <div className="flex max-w-full overflow-x-auto rounded-xl bg-surface-sunken p-1">
                {monochromes.map((option) => (
                  <button
                    key={option.name}
                    type="button"
                    aria-pressed={palette === option}
                    onClick={() => setPalette(option)}
                    className="flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-secondary hover:text-primary aria-pressed:bg-surface-raised aria-pressed:text-primary aria-pressed:shadow-sm"
                  >
                    <span
                      className="size-2.5 rounded-full"
                      style={{
                        background: option.accent ?? (option[mode]['action.primary'] as string),
                      }}
                    />
                    {option.name}
                  </button>
                ))}
                <select
                  aria-label="Compare with previous palettes"
                  className="rounded-lg bg-transparent px-2 text-secondary has-[option:checked:not([disabled])]:bg-surface-raised"
                  value={comparisons.includes(palette) ? palette.name : ''}
                  onChange={(event) => {
                    const match = comparisons.find((entry) => entry.name === event.target.value)

                    if (match) setPalette(match)
                  }}
                >
                  <option value="" disabled>
                    Compare
                  </option>
                  {comparisons.map((entry) => (
                    <option key={entry.name} value={entry.name}>
                      {entry.name} · Orange
                    </option>
                  ))}
                </select>
              </div>
              <select
                aria-label="Sample page"
                className="rounded-lg border border-line-control bg-surface-sheet px-2 py-1.5"
                value={session}
                onChange={(e) => select(e.target.value)}
              >
                {scenes.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
                {!scenes.some(([id]) => id === session) && <option value={session}>Task</option>}
              </select>
              <div className="ml-auto flex items-center gap-2">
                {(['light', 'dark'] as const).map((value) => (
                  <Button
                    key={value}
                    variant="ghost"
                    size="sm"
                    aria-pressed={mode === value}
                    className="aria-pressed:bg-state-selected aria-pressed:text-primary"
                    onClick={() => setMode(value)}
                  >
                    {value === 'light' ? <Sun size={15} /> : <Moon size={15} />}
                    {value === 'light' ? 'Light' : 'Dark'}
                  </Button>
                ))}
                <Button size="sm" onClick={() => void copy()}>
                  {copied === palette.name ? <Check size={14} /> : <Copy size={14} />}
                  {copied === palette.name ? 'Copied' : 'Copy tokens'}
                </Button>
              </div>
            </header>
            <div className="min-h-0 flex-1">
              <Workspace session={session} select={select} />
            </div>
            <footer className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line-control/60 px-4 py-2.5 text-xs text-secondary">
              <span>Sample workspace</span>
              {[
                'surface.canvas',
                'surface.sheet',
                'surface.raised',
                'text.primary',
                'action.primary',
                'accent.primary',
                'bubble.user',
                'bubble.assistant',
              ].map((key) => (
                <span key={key} className="flex items-center gap-1.5" title={key}>
                  <span
                    className="size-3 rounded-sm ring-1 ring-line-control"
                    style={{ background: theme[key] as string }}
                  />
                  {theme[key] as string}
                </span>
              ))}
              <a className="ml-auto text-link hover:underline" href="#contrast">
                Min. text contrast {worst.toFixed(2)}:1 ↓
              </a>
            </footer>
          </section>
          <section id="contrast" className="mx-auto max-w-5xl px-5 py-8">
            <h2 className="font-semibold">{palette.name} · Text contrast</h2>
            <p className="mt-1 text-sm text-secondary">
              Lowest ratio across four surfaces and the selected sidebar row. Buttons and badges use
              their own label and fill. Target ≥ 4.5:1.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-right text-sm tabular-nums">
                <thead>
                  <tr>
                    <th className="text-left">Mode</th>
                    {Object.keys(scores).map((key) => (
                      <th className="p-2 font-medium" key={key}>
                        {key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(['light', 'dark'] as const).map((value) => (
                    <tr key={value} className="border-t border-line-control">
                      <th className="text-left font-medium capitalize">{value}</th>
                      {Object.entries(ratios(palette[value])).map(([key, ratio]) => (
                        <td key={key} className={`p-2 ${ratio < 4.5 ? 'text-status-danger' : ''}`}>
                          {ratio.toFixed(2)}:1
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </ToastProvider>
    </ThemeContext.Provider>
  )
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={USER}>
        <Gallery />
      </CurrentUserContext.Provider>
    </QueryClientProvider>,
  )
