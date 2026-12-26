import { lazy, Suspense } from 'react'
import { ChannelPane } from '../../web/src/components/channels/ChannelPane'
import { Sidebar } from '../../web/src/components/Sidebar'
import { queryClient } from '../../web/src/lib/query/client'
import { workspaceQueryKey } from '../../web/src/lib/projectWorkspace'
import { DM, TASK, TEAM, TEAM_INFO, USER } from '../../web/src/gallery-secondary-sidebar/fixtures'
import type { Scene } from '../src/tour'
import { showScene, pipChat } from './launch'
import { showBrowser } from './browser'

const loadCode = () => import('./Code')
const Code = lazy(loadCode)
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
        {code ? (
          <Suspense fallback={<div className="m-auto text-secondary">Opening code…</div>}>
            <Code scene={scene} />
          </Suspense>
        ) : (
          <main
            data-workspace-focus-surface="session"
            className="workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            <ChannelPane
              key={session}
              teamId={TEAM}
              channelId={session}
              user={USER}
              onOpenSession={noop}
              onOpenTask={noop}
              onOpenNgertiinLink={noop}
            />
          </main>
        )}
      </div>
    </div>
  )
}

const container = document.getElementById('root')!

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

let previous: Scene
export function renderWorkspace(scene: Scene) {
  if (previous !== scene) {
    if (previous === 'results') {
      container.inert = true
      for (const element of disabled) element.inert = false
      disabled.clear()
    }
    showScene(scene)
    if (isBrowser(scene)) showBrowser(scene)
    // Warm the editor during the preceding scene, only for visitors watching the tour.
    if (scene === 'open') void loadCode()
    if (isCode(scene)) {
      void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(TEAM, TASK) })
    }
    previous = scene
  }
  return <Workspace scene={scene} />
}
