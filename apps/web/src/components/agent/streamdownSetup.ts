import { cjk } from '@streamdown/cjk'
import { createCodePlugin } from '@streamdown/code'
import { useEffect, useState } from 'react'

import type { DiagramPlugin } from '@streamdown/mermaid'

const code = createCodePlugin({ themes: ['github-light', 'night-owl'] })
// cjk: ends an autolink at CJK punctuation. Without it `https://…/ec2，然後`
// swallows the rest of the sentence into the href.
const plain = {
  plugins: { code, cjk },
  controls: { code: { copy: true, download: false }, table: false, mermaid: false },
}

const MERMAID_FENCE = /```[ \t]*mermaid\b/i

let loadedMermaid: DiagramPlugin | null = null
let mermaidPromise: Promise<DiagramPlugin> | null = null
let cachedDiagramLight: ReturnType<typeof buildDiagramSetup> | null = null
let cachedDiagramDark: ReturnType<typeof buildDiagramSetup> | null = null

function buildDiagramSetup(mermaid: DiagramPlugin, dark: boolean) {
  return {
    plugins: { ...plain.plugins, mermaid },
    controls: {
      ...plain.controls,
      mermaid: { fullscreen: true, copy: false, download: false, panZoom: false },
    },
    mermaid: { config: { theme: dark ? ('dark' as const) : ('neutral' as const) } },
  }
}

function loadMermaid(): Promise<DiagramPlugin> {
  if (loadedMermaid) return Promise.resolve(loadedMermaid)
  mermaidPromise ??= import('@streamdown/mermaid').then((mod) => {
    loadedMermaid = mod.mermaid
    cachedDiagramLight = buildDiagramSetup(mod.mermaid, false)
    cachedDiagramDark = buildDiagramSetup(mod.mermaid, true)

    return mod.mermaid
  })

  return mermaidPromise
}

/**
 * Streamdown's plugins and controls. `@streamdown/mermaid` (and `mermaid` itself)
 * is dynamically loaded only when `diagrams` is enabled AND the markdown contains
 * a ```mermaid fence, keeping startup JS lean for chat and non-diagram views.
 */
export function useStreamdownSetup(diagrams: boolean, dark: boolean, markdown: string) {
  const needsMermaid = diagrams && MERMAID_FENCE.test(markdown)
  const [ready, setReady] = useState(() => loadedMermaid !== null)

  useEffect(() => {
    if (!needsMermaid || loadedMermaid) return
    let active = true

    void loadMermaid().then(() => {
      if (active) setReady(true)
    })

    return () => {
      active = false
    }
  }, [needsMermaid])

  if (!needsMermaid || !ready || !loadedMermaid) return plain

  return dark
    ? (cachedDiagramDark ?? buildDiagramSetup(loadedMermaid, true))
    : (cachedDiagramLight ?? buildDiagramSetup(loadedMermaid, false))
}
