import { useEffect, useState } from 'react'

import { DesktopFrame, WebFrame } from './frames'
import { presets, readSettings, stepsFor } from './settings'
import { Toolbar } from './Toolbar'

import type { Settings } from './settings'

export function Gallery() {
  const [settings, setSettings] = useState(() => readSettings())
  const [light, setLight] = useState(() => !matchMedia('(prefers-color-scheme: dark)').matches)
  const [loading, setLoading] = useState(true)
  const Frame = settings.mode === 'desktop' ? DesktopFrame : WebFrame

  useEffect(() => {
    document.documentElement.classList.toggle('light', light)
    window.dispatchEvent(new Event('onboarding-theme'))
  }, [light])

  useEffect(() => {
    const ready = () => setLoading(false)
    const follow = (event: Event) => {
      const next = (event as CustomEvent<Settings>).detail

      history.replaceState(null, '', `?${new URLSearchParams(next).toString()}`)
      setSettings(next)
    }

    window.addEventListener('onboarding-ready', ready)
    window.addEventListener('onboarding-follow', follow)

    return () => {
      window.removeEventListener('onboarding-ready', ready)
      window.removeEventListener('onboarding-follow', follow)
    }
  }, [])

  function update(patch: Partial<Settings>) {
    const next = { ...settings, ...patch, ...(patch.journey && presets(patch.journey)) }
    const steps = stepsFor(next)

    if (
      (patch.journey && patch.journey !== 'free') ||
      !steps.includes(next.step) ||
      (patch.mode === 'desktop' && next.step === 'signin' && steps[0] === 'splash')
    )
      next.step = steps[0]
    if (next.step === 'invites') next.invites = 'some'
    history.replaceState(null, '', `?${new URLSearchParams(next).toString()}`)
    setSettings(next)
    if (next.mode !== settings.mode) setLoading(true)
    else window.dispatchEvent(new Event(patch.runtimes ? 'onboarding-mac' : 'onboarding-jump'))
  }

  return (
    <div className="grid h-dvh min-h-0 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-surface-canvas text-main">
      <Toolbar
        settings={settings}
        update={update}
        restart={() => update({ step: stepsFor(settings)[0] })}
        light={light}
        toggleTheme={() => setLight(!light)}
      />
      <main className="col-start-2 row-start-2 flex min-h-0 min-w-0 items-center justify-center p-2 pt-[52px] md:p-4">
        <Frame>
          <div className="relative min-h-0 flex-1 bg-main">
            {loading && (
              <p
                className="absolute inset-0 grid place-items-center text-sm text-secondary"
                role="status"
              >
                Loading preview…
              </p>
            )}
            <iframe
              title="Onboarding preview"
              className="relative block size-full border-0"
              src="?preview"
            />
          </div>
        </Frame>
      </main>
    </div>
  )
}
