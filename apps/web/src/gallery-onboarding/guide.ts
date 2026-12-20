import { t } from '../i18n'

import { stepsFor } from './settings'

import type { Settings, Step } from './settings'

function entryActions({ step, access }: Settings) {
  if (!['connect', 'checking', 'accounts', 'authorize'].includes(step)) return []
  const actions = [t('Connect account')]

  if (step === 'checking')
    actions.push(access === 'personal' ? t('Use a private cloud computer') : t('Use team AI'))
  if (step === 'authorize') actions.push('Codex')

  return actions
}

function dialogStep(dialog: Element) {
  if (dialog.querySelector('a[href*="codex/device"]')) return 'authorize'
  if (dialog.textContent.includes('Codex')) return 'accounts'
  if (dialog.textContent.includes(t('Your own computer'))) return 'connect'
}

function visibleStep(): Step | undefined {
  const login = document.querySelector('.onb-login [data-page]')?.getAttribute('data-page')

  if (login === '3') return 'mfa'
  if (login === '2') return 'code'
  if (login === '1') return 'signin'
  const bot = document.querySelector('#gb-name')
  const landing = document.querySelector('[data-landing]')?.getAttribute('data-landing')

  if (!bot && landing !== 'home' && landing !== 'intro') return
  // Sign-in success toasts are non-modal dialogs. They do not represent a step.
  const dialog = document.querySelector('[role="dialog"]:not([aria-modal="false"])')

  if (dialog) return dialogStep(dialog)
  const buttons = Array.from(document.querySelectorAll('button'))
  const has = (label: string) => buttons.some((button) => button.textContent.trim() === label)

  if (bot) return has(t('Create & start chat')) ? 'review' : 'complete'
  if (has(t('Start chat'))) return 'ready'
  if (has(t('Connect account'))) return landing === 'home' ? 'home' : 'intro'
}

// Observe inner steps without remounting the real form, its picker, or its draft.
export function followPreview(initial: Settings) {
  let current = initial
  let live = true
  const actions = entryActions(initial)

  function follow(step: Step) {
    if (!live || step === current.step) return
    const next = { ...current, step }

    if (step === 'complete' && current.journey === 'invited') {
      next.journey = 'new'
      next.invites = 'none'
    } else if (['intro', 'ready'].includes(step) && ['new', 'personal'].includes(current.journey)) {
      next.journey = 'later'
    }
    if (!stepsFor(next).includes(step)) {
      if (['accounts', 'authorize', 'connect', 'checking'].includes(step)) return
      next.journey = 'free'
    }
    current = next
    parent.dispatchEvent(new CustomEvent('onboarding-follow', { detail: next }))
  }

  function sync() {
    const entry = actions[0]

    if (entry) {
      const target = Array.from(document.querySelectorAll('button')).find(
        (button) => !button.disabled && button.textContent.trim().startsWith(entry),
      )

      if (target) {
        actions.shift()
        target.click()
      }

      return
    }
    const step = visibleStep()

    if (step) follow(step)
  }

  const observer = new MutationObserver(sync)

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-page', 'disabled'],
  })

  return {
    follow,
    dispose() {
      live = false
      observer.disconnect()
    },
  }
}
