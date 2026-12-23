import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import '../../web/src/index.css'
import './layout.css'
import { AgentPanel } from '../../web/src/components/agent/AgentPanel'
import { ChannelPane } from '../../web/src/components/channels/ChannelPane'
import { Sidebar } from '../../web/src/components/Sidebar'
import { CodeDiff } from '../../web/src/components/code/CodeDiff'
import { ToastProvider } from '../../web/src/components/ui/ToastProvider'
import { CurrentUserContext } from '../../web/src/hooks/useCurrentUser'
import { ThemeContext } from '../../web/src/hooks/useTheme'
import { queryClient } from '../../web/src/lib/query/client'
import { workspaceQueryKey } from '../../web/src/lib/projectWorkspace'
import { DM, TASK, TEAM, TEAM_INFO, USER } from '../../web/src/gallery-secondary-sidebar/fixtures'
import { workspace } from '../../web/src/gallery-secondary-sidebar/sampleChats'
import { tour, type Scene } from '../src/tour'
import { setup, showScene, pipChat } from './launch'
import { showBrowser } from './browser'
import { Briefing, type Period } from './Briefing'
import { Features } from './Features'
import { features, type Feature } from '../src/features'

const noop = () => false
const isCode = (scene: Scene) =>
  scene === 'edit' || scene === 'notice' || scene === 'test' || scene === 'done'
const isBrowser = (scene: Scene) => scene === 'open' || scene === 'filter' || scene === 'export'

function Workspace({ scene }: { scene: Scene }) {
  const code = isCode(scene)
  const browsing = isBrowser(scene)
  const session = code ? TASK : browsing ? pipChat : DM
  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-surface-canvas text-primary">
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          scope={{ kind: 'team', teamId: TEAM }}
          active={'agent-session:' + session}
          agentSessionId={session}
          user={USER}
          teamSegment={{ label: TEAM_INFO.name }}
          onSelect={noop}
          onLogout={noop}
          collapsed={false}
          onToggleCollapse={noop}
        />
      </div>
      <div className="workspace-desk relative flex min-w-0 flex-1">
        <main
          data-workspace-focus-surface="session"
          className="workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {code ? (
            <AgentPanel
              key={scene}
              variant="page"
              open
              teamId={TEAM}
              userName={USER.name}
              sessionId={TASK}
              focusComposerOnOpen={false}
              isTeamAdmin
              onSessionChange={noop}
              onOpenNgertiinLink={noop}
              onOpenAgentSettings={noop}
            />
          ) : (
            <ChannelPane
              key={session}
              teamId={TEAM}
              channelId={session}
              user={USER}
              onOpenSession={noop}
              onOpenTask={noop}
              onOpenNgertiinLink={noop}
            />
          )}
        </main>
        {code && (
          <div className="demo-diff flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-sheet">
            <CodeDiff teamId={TEAM} sessionId={TASK} binding={workspace} />
          </div>
        )}
      </div>
    </div>
  )
}

setup()
const container = document.getElementById('root')!
const root = createRoot(container)

// Only the result recording is interactive. Keep the rest of the application
// out of the tab order, including the composer and the sidebar.
const disabled = new Set<HTMLElement>()
container.addEventListener(
  'loadedmetadata',
  (event) => {
    if (previous !== 'results' || !(event.target instanceof HTMLVideoElement)) return
    let player = event.target.parentElement
    while (player?.parentElement && player !== container) {
      for (const sibling of player.parentElement.children) {
        if (sibling instanceof HTMLElement && sibling !== player && !sibling.inert) {
          sibling.inert = true
          disabled.add(sibling)
        }
      }
      player = player.parentElement
    }
    container.inert = false
  },
  true,
)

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

let previous: Scene
function render(scene: Scene | Period, light: boolean) {
  const brief = scene === 'night' || scene === 'dawn' || scene === 'morning'
  if (!brief && previous !== scene) {
    if (previous === 'results') {
      container.inert = true
      for (const element of disabled) element.inert = false
      disabled.clear()
    }
    showScene(scene)
    if (isBrowser(scene)) showBrowser(scene)
    if (isCode(scene)) {
      void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(TEAM, TASK) })
    }
    previous = scene
  }
  paint(brief ? <Briefing key={scene} period={scene} /> : <Workspace scene={scene} />, light)
}
const isBriefing = location.search === '?briefing'
const isFeatures = location.search === '?features'
if (isBriefing) container.inert = false
// The features frame waits for its first beat, so it never flashes another scene.
if (!isFeatures) render(isBriefing ? 'night' : 'brief', true)
parent.postMessage(
  isFeatures ? 'features-ready' : isBriefing ? 'briefing-ready' : 'workspace-ready',
  location.origin,
)
window.addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== location.origin) return
  const { scene, light, feature, beat } = event.data ?? {}
  if (isFeatures) {
    if (features.find((item) => item.id === feature)?.beats[beat])
      paint(<Features feature={feature as Feature} beat={beat} />, Boolean(light))
    return
  }
  if (isBriefing) {
    if (scene === 'night' || scene === 'dawn' || scene === 'morning') render(scene, Boolean(light))
    return
  }
  if (tour.some((part) => part.scenes.some((item) => item.id === scene)))
    render(scene, Boolean(light))
})
