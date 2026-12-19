import { memo, useMemo } from 'react'

import { useTyped } from './useTyped'

const letters = (text: string) =>
  typeof Intl.Segmenter === 'undefined'
    ? Array.from(text)
    : Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment)

/**
 * Text that types itself out behind a pixel block caret. The untyped rest keeps its
 * place invisibly, so lines never reflow as it types; readers get the whole text at once.
 */
export const Typewriter = memo(function Typewriter({
  text,
  delay = 0,
  tick = 32,
  words = false,
  reduce,
  caret = true,
}: {
  text: string
  delay?: number
  /** ms per unit. */
  tick?: number
  /** Type a word at a time instead of a letter. */
  words?: boolean
  reduce: boolean
  /** A caret rides the end of the text while it types. */
  caret?: boolean
}) {
  const units = useMemo(
    () => (words ? (text.match(/\S+\s*|\s+/g) ?? []) : letters(text)),
    [text, words],
  )
  const count = useTyped(units.length, delay, tick, reduce)
  const done = count >= units.length

  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words
          ? units.slice(0, count).map((word, i) => (
              <span key={i} className="onb-word">
                {word}
              </span>
            ))
          : units.slice(0, count).join('')}
        {caret && count > 0 && !done && <span className="onb-caret" />}
        <span className="opacity-0">{units.slice(count).join('')}</span>
      </span>
    </>
  )
})
