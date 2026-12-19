import { cleanCode, hasNonDigits, pasteIntoCode } from '../lib/codeEntry'

import { Input } from './ui/input'

import type { Ref } from 'react'

export const codeInputClasses = 'min-h-[38px] titlebar-no-drag t-input'

/**
 * A six-digit code field: digits only, a pasted code ("123-456", "Your code:
 * 123456") replaces it, and one-time-code autofill works. Used for sign-in codes
 * and authenticator codes alike.
 */
export function CodeInput({
  value,
  onChange,
  inputRef,
  autoFocus,
}: {
  value: string
  onChange: (next: string) => void
  inputRef?: Ref<HTMLInputElement>
  autoFocus?: boolean
}) {
  return (
    <Input
      value={value}
      ref={inputRef}
      autoFocus={autoFocus}
      onChange={(e) => onChange(cleanCode(e.target.value))}
      // Typed letters, spaces and symbols never go in; the cursor stays put.
      onBeforeInput={(e) => {
        if (hasNonDigits(e.data)) e.preventDefault()
      }}
      onPaste={(e) => {
        const input = e.currentTarget
        const pasted = pasteIntoCode(
          value,
          {
            start: input.selectionStart ?? value.length,
            end: input.selectionEnd ?? value.length,
          },
          e.clipboardData.getData('text'),
        )

        e.preventDefault()
        onChange(pasted.code)
        requestAnimationFrame(() => input.setSelectionRange(pasted.caret, pasted.caret))
      }}
      placeholder="000000"
      inputMode="numeric"
      autoComplete="one-time-code"
      className={`${codeInputClasses} text-center text-[18px] tracking-[8px] font-mono`}
    />
  )
}
