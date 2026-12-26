import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import '../../web/src/index.css'
import './layout.css'
import { ToastProvider } from '../../web/src/components/ui/ToastProvider'
import { CurrentUserContext } from '../../web/src/hooks/useCurrentUser'
import { ThemeContext } from '../../web/src/hooks/useTheme'
import { queryClient } from '../../web/src/lib/query/client'
import { USER } from '../../web/src/gallery-secondary-sidebar/fixtures'
import { tour } from '../src/tour'
import { setup } from './launch'
import { features, type Feature } from '../src/features'

const noop = () => false
setup()
const container = document.getElementById('root')!
const root = createRoot(container)

function paint(content: ReactNode, light: boolean) {
  const mode = light ? 'light' : 'dark'
  document.documentElement.classList.toggle('light', light)
  document.documentElement.classList.toggle('dark', !light)
  root.render(
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={USER}>
        <ThemeContext.Provider value={{ preference: mode, resolved: mode, setPreference: noop }}>
          <ToastProvider>{content}</ToastProvider>
        </ThemeContext.Provider>
      </CurrentUserContext.Provider>
    </QueryClientProvider>,
  )
}

// Each iframe loads only its own view. Tell the parent to start the clock once it's ready.
const view =
  location.search === '?features'
    ? await import('./Features')
    : location.search === '?briefing'
      ? await import('./Briefing')
      : await import('./Workspace')

if ('Briefing' in view) container.inert = false
if (parent === window) {
  if ('renderWorkspace' in view) paint(view.renderWorkspace('brief'), true)
  if ('Briefing' in view) paint(<view.Briefing period="night" />, true)
}
window.addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== location.origin) return
  const { scene, light, feature, beat } = event.data ?? {}
  if ('Features' in view) {
    if (features.find((item) => item.id === feature)?.beats[beat])
      paint(<view.Features feature={feature as Feature} beat={beat} />, Boolean(light))
  } else if ('Briefing' in view) {
    if (scene === 'night' || scene === 'dawn' || scene === 'morning')
      paint(<view.Briefing key={scene} period={scene} />, Boolean(light))
  } else if (tour.some((part) => part.scenes.some((item) => item.id === scene))) {
    paint(view.renderWorkspace(scene), Boolean(light))
  }
})
parent.postMessage(
  'Features' in view ? 'features-ready' : 'Briefing' in view ? 'briefing-ready' : 'workspace-ready',
  location.origin,
)
