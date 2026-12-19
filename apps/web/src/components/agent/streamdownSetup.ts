import { cjk } from '@streamdown/cjk'
import { useEffect, useState } from 'react'
import { bundledLanguages, bundledLanguagesInfo, createHighlighter } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import type {
  CodeHighlighterPlugin,
  HighlightOptions,
  HighlightResult,
  ThemeInput,
} from '@streamdown/code'
import type { DiagramPlugin } from '@streamdown/mermaid'
import type { BundledLanguage, Highlighter } from 'shiki'

const MAX_TOKEN_CACHE = 256
const THEMES: [ThemeInput, ThemeInput] = ['github-light', 'night-owl']
const regexEngine = createJavaScriptRegexEngine({ forgiving: true })
const languageAliases = Object.fromEntries(
  bundledLanguagesInfo.flatMap((info) => (info.aliases ?? []).map((alias) => [alias, info.id])),
)
const supportedLanguageSet = new Set<string>(Object.keys(bundledLanguages))
const supportedLanguageList = Array.from(supportedLanguageSet) as BundledLanguage[]

const highlighterPromises = new Map<string, Promise<Highlighter>>()
const resolvedHighlighters = new Map<string, Highlighter>()
const tokenCache = new Map<string, HighlightResult>()
const pendingCallbacks = new Map<string, Set<(result: HighlightResult) => void>>()

function normalizeLanguage(language: string): string {
  const lower = language.trim().toLowerCase()

  return languageAliases[lower] ?? lower
}

function themeName(theme: ThemeInput): string {
  return typeof theme === 'string' ? theme : (theme.name ?? 'custom')
}

function highlighterKey(lang: string, themes: [ThemeInput, ThemeInput]): string {
  return `${lang}:${themeName(themes[0])}:${themeName(themes[1])}`
}

function tokenCacheKey(code: string, lang: string, themes: [string, string]): string {
  return `${lang}:${themes[0]}:${themes[1]}:${code}`
}

function cacheTokens(key: string, result: HighlightResult) {
  tokenCache.delete(key)
  tokenCache.set(key, result)
  if (tokenCache.size > MAX_TOKEN_CACHE) {
    const oldest = tokenCache.keys().next().value

    if (oldest !== undefined) tokenCache.delete(oldest)
  }
}

function getOrLoadHighlighter(
  lang: string,
  themes: [ThemeInput, ThemeInput],
): Promise<Highlighter> {
  const key = highlighterKey(lang, themes)
  const existing = highlighterPromises.get(key)

  if (existing) return existing
  const promise = createHighlighter({
    themes,
    langs: lang === 'text' ? [] : [lang as BundledLanguage],
    engine: regexEngine,
  }).then((instance) => {
    resolvedHighlighters.set(key, instance)

    return instance
  })

  highlighterPromises.set(key, promise)

  return promise
}

// Sync-capable Shiki plugin with bounded LRU token cache: once a language has
// loaded, newly scrolled-in code blocks highlight synchronously on frame 1
// instead of flashing plain text before async tokenization finishes.
const code: CodeHighlighterPlugin = {
  name: 'shiki',
  type: 'code-highlighter',
  supportsLanguage(language: BundledLanguage) {
    return supportedLanguageSet.has(normalizeLanguage(language))
  },
  getSupportedLanguages() {
    return supportedLanguageList
  },
  getThemes() {
    return THEMES
  },
  highlight(
    { code: source, language, themes }: HighlightOptions,
    callback?: (result: HighlightResult) => void,
  ): HighlightResult | null {
    const normalized = normalizeLanguage(language)
    const themePair: [string, string] = [themeName(themes[0]), themeName(themes[1])]
    const key = tokenCacheKey(source, normalized, themePair)
    const cached = tokenCache.get(key)

    if (cached) {
      // Refresh LRU recency.
      tokenCache.delete(key)
      tokenCache.set(key, cached)

      return cached
    }
    const targetLang = supportedLanguageSet.has(normalized) ? normalized : 'text'
    const hKey = highlighterKey(targetLang, themes)
    const ready = resolvedHighlighters.get(hKey)

    if (ready) {
      const langToUse = ready.getLoadedLanguages().includes(targetLang) ? targetLang : 'text'
      const result = ready.codeToTokens(source, {
        lang: langToUse as BundledLanguage | 'text',
        themes: { light: themePair[0], dark: themePair[1] },
      })

      cacheTokens(key, result)

      return result
    }
    if (callback) {
      let listeners = pendingCallbacks.get(key)

      if (!listeners) {
        listeners = new Set()
        pendingCallbacks.set(key, listeners)
      }
      listeners.add(callback)
    }
    void getOrLoadHighlighter(targetLang, themes)
      .then((instance) => {
        const langToUse = instance.getLoadedLanguages().includes(targetLang) ? targetLang : 'text'
        const result = instance.codeToTokens(source, {
          lang: langToUse as BundledLanguage | 'text',
          themes: { light: themePair[0], dark: themePair[1] },
        })

        cacheTokens(key, result)
        const listeners = pendingCallbacks.get(key)

        if (listeners) {
          for (const listener of listeners) listener(result)
          pendingCallbacks.delete(key)
        }
      })
      .catch(() => {
        pendingCallbacks.delete(key)
      })

    return null
  },
}

// cjk: ends an autolink at CJK punctuation. Without it `https://…/ec2，然後`
// swallows the rest of the sentence into the href.
const plain = {
  plugins: { code, cjk },
  controls: { code: { copy: true, download: false }, table: false, mermaid: false },
}

// Conservative check for single-line plain prose that needs no Markdown, GFM
// autolink, HTML sanitization, or runtime file-path parsing.
const RICH_MARKDOWN_HINT = /[\n*_`#[\]()<>~|\\/@:]|www\.|^\s*(?:\d+\.|[-+])\s/i

export function isPlainTextOnly(value: string): boolean {
  return value.length > 0 && value.length <= 2000 && !RICH_MARKDOWN_HINT.test(value)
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
