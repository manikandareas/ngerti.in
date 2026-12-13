import { useCodePreferences } from '../../app/workspace/code/codePreferences'
import { locale } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'
import type { RefObject } from 'react'

function ReadSelection({ text }: { text: string }) {
  const { reading } = useCodePreferences()
  const [readingNow, setReadingNow] = useState(false)
  const current = useRef<SpeechSynthesisUtterance | null>(null)

  useEffect(() => {
    const stop = () => {
      if (!current.current) return
      current.current = null
      window.speechSynthesis.cancel()
      setReadingNow(false)
    }

    window.addEventListener('blur', stop)

    return () => {
      window.removeEventListener('blur', stop)
      stop()
    }
  }, [text, reading])
  if (
    reading === 'off' ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === 'undefined'
  )
    return null
  const play = () => {
    const synth = window.speechSynthesis

    if (current.current) {
      current.current = null
      synth.cancel()
      setReadingNow(false)

      return
    }
    if (text.length > 4000) {
      toast.info(t('Select up to 4,000 characters to read aloud.'))

      return
    }
    const voices = synth.getVoices().filter((voice) => voice.localService)
    const voice =
      voices.find((item) => item.lang.split('-')[0] === locale.split('-')[0]) ??
      voices.find((item) => item.default) ??
      voices[0]

    if (!voice) {
      toast.info(t('No local voice is available on this device.'))

      return
    }
    const utterance = new SpeechSynthesisUtterance(text)

    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = { slow: 0.8, normal: 1, fast: 1.25 }[reading]
    const finished = () => {
      if (current.current === utterance) {
        current.current = null
        setReadingNow(false)
      }
    }

    utterance.onend = finished
    utterance.onerror = finished
    current.current = utterance
    setReadingNow(true)
    synth.speak(utterance)
  }

  return (
    <Button size="sm" variant="ghost" onClick={play}>
      {readingNow ? t('Stop reading') : t('Read aloud')}
    </Button>
  )
}

export function SelectedMessage({
  root,
  quote,
  start,
}: {
  root: RefObject<HTMLElement | null>
  quote: (value: string) => void
  start?: (text: string) => void
}) {
  const [text, setText] = useState('')

  useEffect(() => {
    const capture = () => {
      const selection = window.getSelection()
      const inside = (node: Node | null | undefined) =>
        !!node &&
        root.current?.contains(node) &&
        node.parentElement?.closest('[data-message-id]') &&
        !node.parentElement.closest('[contenteditable],textarea,input')

      setText(
        selection &&
          !selection.isCollapsed &&
          inside(selection.anchorNode) &&
          inside(selection.focusNode)
          ? selection.toString().trim()
          : '',
      )
    }

    document.addEventListener('selectionchange', capture)

    return () => document.removeEventListener('selectionchange', capture)
  }, [root])
  if (!text) return null
  const choose = (fn: (selected: string) => void) => {
    if (text.length > 48_000) {
      toast.error(t('Select a shorter excerpt.'))

      return
    }
    fn(
      text
        .split('\n')
        .map((line) => '> ' + line)
        .join('\n'),
    )
    window.getSelection()?.removeAllRanges()
    setText('')
  }

  return (
    <div
      className="absolute inset-x-0 top-12 z-20 mx-auto flex w-fit max-w-full gap-1 rounded-lg border border-line-control bg-surface p-1 shadow-md"
      onMouseDown={(e) => e.preventDefault()}
    >
      <ReadSelection text={text} />
      <Button variant="ghost" size="sm" onClick={() => choose(quote)}>
        {start ? t('Quote') : t('Add to parent draft')}
      </Button>
      {start && (
        <Button variant="ghost" size="sm" onClick={() => choose(start)}>
          {t('Start side chat')}
        </Button>
      )}
    </div>
  )
}
