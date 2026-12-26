'use dom'
// The emulator. It draws bytes and gives back keys; the socket and its token stay outside.
import '@xterm/xterm/css/xterm.css'

import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useDOMImperativeHandle } from 'expo/dom'
import { useEffect, useRef } from 'react'

import type { JSONValue } from 'expo/build/dom/dom.types'
import type { DOMImperativeFactory, DOMProps } from 'expo/dom'
import type { Ref } from 'react'

export type TerminalView = {
  /** Base64 chunks. xterm takes bytes, so a character split over two of them stays whole. */
  write: (...chunks: JSONValue[]) => void
  reset: () => void
  blur: () => void
} & DOMImperativeFactory

const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

type Props = {
  theme: { background: string; foreground: string; cursor: string; selectionBackground: string }
  ref: Ref<TerminalView>
  /** Also says that it can draw. */
  onSize: (cols: number, rows: number) => Promise<void>
  onKeys: (data: string) => Promise<void>
  onFocus: (focused: boolean) => Promise<void>
  dom?: DOMProps
}

export default function TerminalEmulator({ ref, onSize, onKeys, onFocus, theme }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const terminal = useRef<Terminal>(null)
  const initialTheme = useRef(theme)
  const calls = useRef({ onSize, onKeys, onFocus })

  useEffect(() => {
    calls.current = { onSize, onKeys, onFocus }
  })
  useEffect(() => {
    const term = new Terminal({
      theme: initialTheme.current,
      fontFamily: 'ui-monospace, Menlo, monospace',
      fontSize: 14,
      lineHeight: 1.35,
      scrollback: 5000,
      cursorBlink: true,
    })
    const fit = new FitAddon()
    const resized = new ResizeObserver(() => fit.fit())

    term.loadAddon(fit)
    term.open(box.current!)
    // A phone keyboard must not change what is typed into a shell.
    for (const [name, value] of [
      ['autocapitalize', 'off'],
      ['autocorrect', 'off'],
      ['autocomplete', 'off'],
      ['spellcheck', 'false'],
    ])
      term.textarea?.setAttribute(name, value)
    term.textarea?.addEventListener('focus', () => void calls.current.onFocus(true))
    term.textarea?.addEventListener('blur', () => void calls.current.onFocus(false))
    term.onData((data) => void calls.current.onKeys(data))
    term.onResize(({ cols, rows }) => void calls.current.onSize(cols, rows))
    terminal.current = term
    fit.fit()
    void calls.current.onSize(term.cols, term.rows)
    resized.observe(box.current!)

    return () => {
      resized.disconnect()
      term.dispose()
    }
  }, [])
  useEffect(() => {
    if (terminal.current) terminal.current.options.theme = theme
  }, [theme])
  useDOMImperativeHandle(
    ref,
    () => ({
      write: (...chunks) => {
        for (const chunk of chunks) terminal.current?.write(bytes(chunk as string))
      },
      reset: () => terminal.current?.reset(),
      blur: () => terminal.current?.blur(),
    }),
    [],
  )

  return (
    // The page behind is white, and xterm measures a box without padding.
    <div style={{ position: 'fixed', inset: 0, background: theme.background }}>
      <div ref={box} style={{ position: 'absolute', inset: '8px 4px 0 14px' }} />
    </div>
  )
}
