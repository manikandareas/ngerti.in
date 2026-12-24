import { useEffect, useLayoutEffect, useState } from 'react'

import { ThemeContext } from '../hooks/useTheme'

import { Conversation } from './Conversation'
import { Gallery } from './Gallery'
import { Plan } from './Plan'
import { Routine } from './Recovery'
import { options, sample, saveView } from './scenarios'
import { Setup } from './Setup'

import type { Demo, Options, Sample, Screen, Translate } from './scenarios'

function Page({ demo }: { demo: Demo }) {
  const { screen } = demo

  if (
    ['setup', 'access', 'later'].includes(screen) ||
    (screen === 'account' && demo.origin === 'later')
  )
    return <Setup demo={demo} />
  if (
    ['usage', 'pending', 'low'].includes(screen) ||
    (screen === 'receipt' && demo.receiptFrom !== 'done')
  )
    return <Plan demo={demo} />
  if (screen === 'routine') return <Routine demo={demo} />

  return <Conversation demo={demo} />
}

const translate =
  (english: boolean): Translate =>
  (id, en) =>
    english ? en : id

export function Playground() {
  const [view, setView] = useState(options)
  const t = translate(view.english)
  const [data, setData] = useState(() => sample(view.screen, t))
  const [revision, reset] = useState(0)
  const theme = view.dark ? 'dark' : 'light'

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('light', !view.dark)
    document.documentElement.lang = view.english ? 'en' : 'id'
  }, [view.dark, view.english])

  useEffect(() => {
    function back() {
      const next = options()

      setView(next)
      setData(sample(next.screen, translate(next.english)))
      reset((n) => n + 1)
    }
    window.addEventListener('popstate', back)

    return () => window.removeEventListener('popstate', back)
  }, [])

  function configure(patch: Partial<Options>) {
    const next = { ...view, ...patch }

    saveView(next, next.screen !== view.screen)
    setView(next)
  }

  function change(patch: Partial<Sample>) {
    setData((prev) => ({ ...prev, ...patch }))
  }

  function jump(screen: Screen) {
    configure({ screen })
    setData(sample(screen, t))
    reset((n) => n + 1)
  }

  const demo: Demo = {
    ...data,
    ...view,
    t,
    change,
    go(screen, patch = {}) {
      configure({ screen })
      change(patch)
    },
    variantChange: (variant) => configure({ variant }),
  }

  return (
    <ThemeContext.Provider
      value={{
        preference: theme,
        resolved: theme,
        setPreference: (next) => configure({ dark: next === 'dark' }),
      }}
    >
      <Gallery demo={demo} jump={jump} configure={configure}>
        <Page key={revision} demo={demo} />
      </Gallery>
    </ThemeContext.Provider>
  )
}
