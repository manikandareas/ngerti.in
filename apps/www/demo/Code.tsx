import { AgentPanel } from '../../web/src/components/agent/AgentPanel'
import { CodeDiff } from '../../web/src/components/code/CodeDiff'
import { TASK, TEAM, USER } from '../../web/src/gallery-secondary-sidebar/fixtures'
import { workspace } from '../../web/src/gallery-secondary-sidebar/sampleChats'
import type { Scene } from '../src/tour'

const noop = () => false

export default function Code({ scene }: { scene: Scene }) {
  return (
    <>
      <main
        data-workspace-focus-surface="session"
        className="workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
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
      </main>
      <div className="demo-diff flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-sheet">
        <CodeDiff teamId={TEAM} sessionId={TASK} binding={workspace} />
      </div>
    </>
  )
}
