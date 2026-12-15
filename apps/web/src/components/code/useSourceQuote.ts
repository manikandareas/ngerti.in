import { useRef } from 'react'

import type { SourceEditor } from './CodeSource'
import type { RefObject } from 'react'

export function useSourceQuote({
  path,
  text,
  preview,
  editor,
  attach,
}: {
  path: string
  text: string
  preview: boolean
  editor: RefObject<SourceEditor | null>
  attach: (text: string) => void
}) {
  const contentRef = useRef<HTMLDivElement>(null)
  const selection = useRef({ start: 0, end: 0 })
  const capture = () => {
    const selected = preview ? undefined : editor.current?.getViewState().selections?.[0]

    if (selected) {
      const { start, end } = selected

      selection.current = {
        start: offsetForLine(text, start.line + 1) + start.character,
        end: offsetForLine(text, end.line + 1) + end.character,
      }

      return
    }
    const current = window.getSelection()
    const container = current?.anchorNode?.getRootNode()
    const inside = contentRef.current?.contains(
      container instanceof ShadowRoot ? container.host : (current?.anchorNode ?? null),
    )
    const value = inside ? (current?.toString() ?? '') : ''
    const offset = value ? text.indexOf(value) : -1

    selection.current =
      offset >= 0 ? { start: offset, end: offset + value.length } : { start: 0, end: 0 }
  }
  const quote = () => {
    const { start, end } = selection.current

    if (start === end) return attach(path)
    const line = text.slice(0, start).split('\n').length
    const last = text.slice(0, end).split('\n').length
    const lines = line === last ? String(line) : `${String(line)}-${String(last)}`

    const quoted = text
      .slice(start, end)
      .split('\n')
      .map((row) => `> ${row}`)
      .join('\n')

    attach(`${path}:${lines}\n${quoted}\n`)
  }

  return { capture, quote, contentRef }
}

function offsetForLine(text: string, line: number) {
  let offset = 0

  for (let i = 1; i < line; i++) {
    const next = text.indexOf('\n', offset)

    if (next === -1) return text.length
    offset = next + 1
  }

  return offset
}
