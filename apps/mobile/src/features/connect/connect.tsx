import { useEffect } from 'react'
import { BackHandler } from 'react-native'

import { copy } from '../../copy'

import { Confirm, Ready } from './arrival'
import { Code, Second } from './code-steps'
import { Address, Email, Password, Scan, Workspace } from './steps'
import { useConnect } from './use-connect'

const STEPS = {
  scan: Scan,
  address: Address,
  email: Email,
  password: Password,
  code: Code,
  second: Second,
  confirm: Confirm,
  workspace: Workspace,
}

export function Connect({
  link,
  origin,
  onClose,
  onDone,
}: {
  link?: string
  origin?: string
  /** Missing on the first start: there is nothing behind this page yet. */
  onClose?: () => void
  onDone: () => void
}) {
  const state = useConnect({ link, origin })
  const { step, back, trouble } = state
  const problem = trouble ? copy().connect.problems[trouble] : undefined

  useEffect(() => {
    if (!back) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back()

      return true
    })

    return () => listener.remove()
  })
  if (step === 'ready') return <Ready state={state} onDone={onDone} />
  const Step = STEPS[step]

  return <Step state={state} problem={problem} onClose={onClose} />
}
