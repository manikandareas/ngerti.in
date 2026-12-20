import { useEffect } from 'react'

import { RUNTIME_INSTANCES_CHANGED } from '../hooks/useRuntimeInstances'
import { t } from '../i18n'

import { navigate } from './journeys'

import type { Sample } from './fixtures'

// Replay entry actions for views held privately inside a production dialog.
// Direct links can reach those views without adding preview props to the product.
export function useEntryActions({
  route: {
    current: { screen },
    journey,
    state,
  },
  follow,
}: Sample) {
  useEffect(() => {
    if (journey.id !== 'bot' || !['bot', 'setup'].includes(screen)) return
    const resume = () => navigate('bot', 5)

    window.addEventListener(RUNTIME_INSTANCES_CHANGED, resume)

    return () => window.removeEventListener(RUNTIME_INSTANCES_CHANGED, resume)
  }, [journey, screen])
  useEffect(() => {
    const actions = entryActions(journey.id, screen, state)
    const advance = () => {
      const next = actions[0]

      if (!next) return
      const button = Array.from(document.querySelectorAll('button')).find(
        (item) => !item.disabled && item.textContent.trim().startsWith(next),
      )

      if (!button) return
      actions.shift()
      if (!actions.length) observer.disconnect()
      button.click()
    }
    const observer = new MutationObserver(advance)

    if (actions.length) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled'],
      })
      advance()
    }
    const track = (event: MouseEvent) => {
      if (!event.isTrusted) return
      if (!(event.target instanceof Element)) return
      const label = event.target.closest('button')?.textContent.trim()

      if (!label) return

      if (label.startsWith('Add another Claude Code')) follow('name')
      if (label.startsWith(t('This computer'))) follow('local')
      if (label.startsWith(t('Rent a computer from Ngertiin'))) follow('rent')
      if (label === t('Add computer')) follow('computer')
      if (label === t('Connect account') && screen !== 'intro') follow(connectStep(screen))
      if (label === t('Back') && ['local', 'registered', 'rent'].includes(screen))
        follow('computer')
    }

    document.addEventListener('click', track, true)

    return () => {
      observer.disconnect()
      document.removeEventListener('click', track, true)
    }
  }, [screen, state, follow, journey])
}

function connectStep(screen: string) {
  if (screen === 'bot') return 'setup'
  if (screen === 'home' || screen === 'workspace') return 'homeCloud'
  if (['setup', 'onboarding'].includes(screen)) return 'computer'

  return 'accounts'
}

function firstChatActions(journey: string, screen: string) {
  const actions: string[] = []

  if (
    ['homeCloud', 'homeCheck'].includes(screen) ||
    (['first', 'personal'].includes(journey) && ['accounts', 'codex'].includes(screen))
  )
    actions.push(t('Connect account'))
  if (screen === 'homeCheck')
    actions.push(journey === 'personal' ? t('Use a private cloud computer') : t('Use team AI'))
  if (['first', 'personal'].includes(journey) && screen === 'codex') actions.push('Codex')

  return actions
}

function entryActions(journey: string, screen: string, state: string) {
  const actions = firstChatActions(journey, screen)

  if (screen === 'registered' && state === 'list') actions.push(t('Local providers'))
  else if (screen === 'local' || screen === 'registered') {
    actions.push(t('This computer'))
    if (screen === 'registered') actions.push(t('Start local runtime'))
  }
  if (screen === 'rent' || screen === 'rented') actions.push(t('Rent a computer from Ngertiin'))
  if (screen === 'rented') actions.push(t('Create computer'))
  if (screen === 'second') actions.push(t('Continue'))
  if (screen === 'bundle') actions.push(t('Choose ZIP and preview'))
  if (state === 'key') actions.push(t('Use an API key instead'))

  return actions
}
