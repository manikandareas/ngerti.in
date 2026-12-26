import { openBrowserAsync } from 'expo-web-browser'
import { useMemo } from 'react'
import { Platform } from 'react-native'
import { EnrichedMarkdownText } from 'react-native-enriched-markdown'
import { useCSSVariable } from 'uniwind'

import type { MarkdownStyle } from 'react-native-enriched-markdown'

const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace'
const INKS = [
  '--color-primary',
  '--color-secondary',
  '--color-link',
  '--color-surface-sunken',
  '--color-line-control',
]

/** What a Bot writes. Links open in the browser sheet and never replace the app. */
export function Markdown({
  children,
  size = 17,
  quiet = false,
  live = false,
  selectable = false,
}: {
  children: string
  size?: number
  /** Secondary text, for a detail under a title. */
  quiet?: boolean
  /** Still being written: an unfinished table or code block does not flicker. */
  live?: boolean
  selectable?: boolean
}) {
  const inks = useCSSVariable(INKS) as string[]
  const [primary, secondary, link, sunken, line] = inks
  const style = useMemo((): MarkdownStyle => {
    const color = quiet ? secondary : primary
    const lineHeight = Math.round(size * 1.42)
    const head = (by: number) => ({
      fontSize: size + by,
      lineHeight: Math.round((size + by) * 1.25),
      fontWeight: '600',
      color: primary,
      marginTop: 10,
      marginBottom: 4,
    })

    return {
      paragraph: { fontSize: size, lineHeight, color, marginTop: 0, marginBottom: 8 },
      h1: head(10),
      h2: head(3),
      h3: head(1),
      h4: head(0),
      list: { fontSize: size, lineHeight, color, bulletColor: color, markerColor: color },
      blockquote: { fontSize: size, lineHeight, color: secondary, borderColor: line },
      link: { color: link, underline: false },
      code: {
        fontFamily: MONO,
        fontSize: size - 2,
        color,
        backgroundColor: sunken,
        borderColor: sunken,
      },
      codeBlock: {
        fontFamily: MONO,
        fontSize: 13,
        lineHeight: 19,
        color: '#f3f1ff',
        backgroundColor: '#16151d',
        borderColor: '#16151d',
        borderRadius: 12,
        padding: 12,
      },
      table: { fontSize: size - 2, color, borderColor: line, headerBackgroundColor: sunken },
      thematicBreak: { color: line, height: 1 },
    }
  }, [primary, secondary, link, sunken, line, quiet, size])

  return (
    <EnrichedMarkdownText
      markdown={children}
      markdownStyle={style}
      flavor="github"
      streamingAnimation={live}
      allowTrailingMargin={false}
      // Holding a message opens its own sheet, which copies all of it.
      selectable={selectable}
      onLinkPress={({ url }) => {
        if (/^https?:/.test(url)) void openBrowserAsync(url)
      }}
    />
  )
}
