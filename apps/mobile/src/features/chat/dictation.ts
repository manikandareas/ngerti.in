import { useIsFocused } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { copy } from '../../copy'
import { snack } from '../../kit/snack'
import { access, askAccess, listen } from '../talk/listen'

import type { Member } from './types'
import type { Listening } from '../talk/listen'

export function useDictation(members: readonly Member[], write: (speech: string) => void) {
  const focused = useIsFocused()
  const [dictating, setDictating] = useState(false)
  const mic = useRef<{ source: Listening; write: typeof write } | null>(null)
  const recording = useRef(0)

  useEffect(() => {
    if (!focused) return
    function cancel() {
      recording.current++
      mic.current?.source.cancel()
      mic.current = null
      setDictating(false)
    }

    const app = AppState.addEventListener('change', (state) => {
      if (state === 'background') cancel()
    })

    return () => {
      app.remove()
      cancel()
    }
  }, [focused])

  async function dictate() {
    const current = mic.current

    if (!focused || (dictating && !current)) return
    const turn = current ? recording.current : ++recording.current

    function broken(speech?: string) {
      if (turn !== recording.current) return
      mic.current = null
      setDictating(false)
      if (speech) write(speech)
      snack.show({ text: copy().talk.broken })
    }
    try {
      if (current) {
        mic.current = null
        const heard = await current.source.finish()

        if (turn !== recording.current) return
        setDictating(false)
        if (heard) current.write(heard)
        else snack.show({ text: copy().talk.nothing })

        return
      }

      setDictating(true)
      const permission = await access()

      if (turn !== recording.current) return
      const allowed = permission === 'ask' ? await askAccess() : permission

      if (turn !== recording.current) return
      if (allowed !== 'yes') {
        setDictating(false)
        snack.show({ text: copy().talk.refused })

        return
      }
      // Partial and final results both replace the same part of the original draft.
      const source = listen(
        members.map((m) => m.name),
        {
          start: () => undefined,
          level: () => undefined,
          text: (speech) => {
            if (turn === recording.current) write(speech)
          },
          broken,
        },
      )

      mic.current = { source, write }
    } catch {
      broken()
    }
  }

  return { dictating, dictate }
}
