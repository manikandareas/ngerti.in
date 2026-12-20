import { QueryClientProvider } from '@tanstack/react-query'

import { ToastProvider } from '../components/ui/ToastProvider'
import { user } from '../gallery-runtime/samples'
import { noop } from '../gallery-runtime/transport'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { ThemeContext } from '../hooks/useTheme'
import { queryClient } from '../lib/query/client'
import { AgentSetupHost } from '../views/onboarding/setup/AgentSetupHost'
import { agentSetup } from '../views/onboarding/setup/agentSetupStore'

import { install } from './fixtures'
import { PreviewBoundary } from './frames'
import { followPreview } from './guide'
import { Preview } from './Preview'
import { readSettings } from './settings'

import type { Root } from 'react-dom/client'

export function mount(root: Root) {
  let revision = 0
  let session: ReturnType<typeof install>
  let guide: ReturnType<typeof followPreview>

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
                <AgentSetupHost />
                <Preview session={session} follow={guide.follow} />
              </PreviewBoundary>
            </ToastProvider>
          </CurrentUserContext.Provider>
        </ThemeContext.Provider>
      </QueryClientProvider>,
    )
  }

  function show(event?: Event) {
    const mode = event?.type === 'onboarding-mac' ? session.desktopMode() : undefined

    if (revision) {
      guide.dispose()
      session.dispose()
      agentSetup.close()
      queryClient.clear()
    }
    revision++
    const settings = readSettings(parent.location.search)

    guide = followPreview(settings)
    const { follow } = guide

    session = install(settings, () => follow('checking'), mode)
    render()
  }
  parent.addEventListener('onboarding-jump', show)
  parent.addEventListener('onboarding-mac', show)
  parent.addEventListener('onboarding-theme', render)
  window.addEventListener('pagehide', () => {
    guide.dispose()
    session.dispose()
    parent.removeEventListener('onboarding-jump', show)
    parent.removeEventListener('onboarding-mac', show)
    parent.removeEventListener('onboarding-theme', render)
  })
  show()
  parent.dispatchEvent(new Event('onboarding-ready'))
}
