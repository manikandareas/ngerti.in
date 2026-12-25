// The two steps that ask for a code.
import { getStringAsync } from 'expo-clipboard'
import { useEffect, useState } from 'react'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { T } from '../../kit/text'

import { CodeBoxes, Field } from './fields'
import { Frame, TextLink } from './frame'

import type { StepProps } from './steps'

const RESEND_S = 60

/** What was typed. A wrong code is typed again from the start. */
function useDigits(problem?: string) {
  const [digits, setDigits] = useState('')
  const [seen, setSeen] = useState(problem)

  if (problem !== seen) {
    setSeen(problem)
    if (problem) setDigits('')
  }

  return [digits, setDigits] as const
}

export function Code({ state, problem, onClose }: StepProps) {
  const words = copy().connect
  const [digits, setDigits] = useDigits(problem)
  const [wait, setWait] = useState(RESEND_S)

  useEffect(() => {
    if (wait === 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)

    return () => clearTimeout(timer)
  }, [wait])

  return (
    <Frame
      title={words.code.title}
      about={words.code.about(state.email.trim())}
      problem={problem}
      onBack={state.back}
      onClose={onClose}
      actions={
        <>
          <BigButton
            tone="quiet"
            disabled={state.busy}
            onPress={() =>
              void getStringAsync().then((text) => {
                const found = /(?<!\d)\d{3}[ -]?\d{3}(?!\d)/.exec(text)?.[0].replace(/\D/g, '')

                if (!found) return state.fail('noCode')
                setDigits(found)
                void state.enterCode(found)
              })
            }
          >
            {words.code.paste}
          </BigButton>
          {wait === 0 ? (
            <TextLink
              onPress={() => {
                setWait(RESEND_S)
                void state.sendCode()
              }}
            >
              {words.code.again}
            </TextLink>
          ) : (
            <T className="py-3 text-center text-[15px] tabular-nums text-tertiary">
              {words.code.wait(wait)}
            </T>
          )}
        </>
      }
    >
      <CodeBoxes
        label={words.code.label}
        value={digits}
        onChange={(next) => {
          setDigits(next)
          if (next) state.clear()
        }}
        onFull={(code) => void state.enterCode(code)}
        disabled={state.busy}
      />
    </Frame>
  )
}

export function Second({ state, problem, onClose }: StepProps) {
  const words = copy().connect
  const [digits, setDigits] = useDigits(problem)
  const [spare, setSpare] = useState(false)

  const change = (next: string) => {
    setDigits(next)
    if (next) state.clear()
  }

  return (
    <Frame
      title={words.second.title}
      about={spare ? words.second.spareAbout : words.second.about}
      problem={problem}
      onBack={state.back}
      onClose={onClose}
      actions={
        <>
          {spare && (
            <BigButton
              disabled={!digits.trim() || state.busy}
              onPress={() => void state.second(digits.trim())}
            >
              {words.enter}
            </BigButton>
          )}
          <TextLink
            onPress={() => {
              setDigits('')
              setSpare(!spare)
            }}
          >
            {spare ? words.second.useApp : words.second.useSpare}
          </TextLink>
        </>
      }
    >
      {spare ? (
        <Field label={words.second.spareLabel} value={digits} onChangeText={change} />
      ) : (
        <CodeBoxes
          label={words.code.label}
          value={digits}
          onChange={change}
          onFull={(code) => void state.second(code)}
          disabled={state.busy}
        />
      )}
    </Frame>
  )
}
