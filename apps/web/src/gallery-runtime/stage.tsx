import { QueryClientProvider } from '@tanstack/react-query'

import { newChatChoiceKey, saveNewChatChoice } from '../components/agent/panel/newChatChoice'
import { ToastProvider } from '../components/ui/ToastProvider'
import { PreviewBoundary } from '../gallery-onboarding/frames'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { ThemeContext } from '../hooks/useTheme'
import { queryClient } from '../lib/query/client'
import { agentSetup } from '../views/onboarding/setup/agentSetupStore'

import { savedKey } from './firstChatSamples'
import { install } from './fixtures'
import { readRoute } from './journeys'
import { Preview } from './Preview'
import { codex, teamId, user } from './samples'
import { noop } from './transport'

import type { Root } from 'react-dom/client'

export function mount(root: Root) {
  let revision = 0
  let sample: ReturnType<typeof install>

  queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })

  function render() {
    const light = parent.document.documentElement.classList.contains('light')
    const resolved = light ? 'light' : 'dark'

    document.documentElement.classList.toggle('light', light)
    root.render(
      <QueryClientProvider client={queryClient}>
        <ThemeContext.Provider value={{ resolved, preference: resolved, setPreference: noop }}>
          <CurrentUserContext.Provider value={user}>
            <ToastProvider key={revision}>
              <PreviewBoundary>
                <Preview sample={sample} />
              </PreviewBoundary>
            </ToastProvider>
          </CurrentUserContext.Provider>
        </ThemeContext.Provider>
      </QueryClientProvider>,
    )
  }

  function show(event?: Event) {
    const route = readRoute(parent.location.hash)
    // A change of access must not remount the live composer or replace its draft.
    const sameJourney =
      revision > 0 && event?.type === 'hashchange' && route.journey === sample.route.journey
    const keepDraft =
      sameJourney &&
      (route.journey.id === 'grant' ||
        (route.journey.id === 'resume' && route.index !== sample.route.index))

    const profile = sameJourney && route.current.screen === 'intro' ? sample.getBot() : undefined

    if (revision) sample.dispose()
    agentSetup.close()
    if (!keepDraft) {
      queryClient.clear()
      revision++
    } else {
      void queryClient.cancelQueries({ queryKey: ['provider-connections', teamId] })
    }

    // Reset the in-memory composer preference so a previous journey cannot select a billing source.
    const preselected = route.journey.id === 'import' || route.current.screen === 'resumeBot'

    const preference = preselected ? codex.id : ''

    saveNewChatChoice(
      newChatChoiceKey(teamId, user.id),
      { runtimeId: route.state === 'sameKey' ? savedKey : preference },
      () => ({
        getItem: () => null,
        setItem: noop,
      }),
    )
    document.documentElement.classList.toggle('web-shell', route.journey.id !== 'desktop')
    sample = install(route, profile)
    render()
  }
  parent.addEventListener('hashchange', show)
  parent.addEventListener('runtime-reset', show)
  parent.addEventListener('runtime-theme', render)
  window.addEventListener('pagehide', () => {
    sample.dispose()
    parent.removeEventListener('hashchange', show)
    parent.removeEventListener('runtime-reset', show)
    parent.removeEventListener('runtime-theme', render)
  })
  show()
  parent.dispatchEvent(new Event('runtime-ready'))
}
