import { useState } from 'react'

import { WorkspaceOnboarding } from '../app/workspace/WorkspaceOnboarding'
import { TeamInvitationsTakeover } from '../components/TeamInvitationsPanel'
import { teamId, user } from '../gallery-runtime/samples'
import { LoginView } from '../views/LoginView'
import { AgentSetupFlow } from '../views/onboarding/setup/AgentSetupFlow'
import { Splash } from '../views/onboarding/Splash'

import { SAVED_ACCOUNTS } from './fixtures'
import { Workspace } from './Workspace'

import type { PreviewSession } from './fixtures'
import type { Settings, Step } from './settings'
import type { FirstBotSetup } from '../api/proactive'

function entry({ journey, step }: Settings): Step {
  if (step === 'ready') return ['home', 'recovery'].includes(journey) ? 'home' : 'intro'
  if (['connect', 'checking', 'accounts', 'authorize'].includes(step)) {
    if (journey === 'home') return 'home'
    if (journey === 'later' || journey === 'invited') return 'intro'

    return 'complete'
  }
  if (step === 'review') return 'complete'

  return step
}

export function Preview({
  session,
  follow,
}: {
  session: PreviewSession
  follow: (step: Step) => void
}) {
  const { settings } = session
  const { journey } = settings
  const [screen, setScreen] = useState(() => entry(settings))
  const go = (target: Step) => {
    follow(target)
    setScreen(target)
  }
  const open = (id: string | null, channelId?: string) => {
    session.enter(id)
    if (!channelId) return go('task')
    go(session.active() ? 'app' : 'intro')
  }
  const finish = (id?: string, bot?: FirstBotSetup, key?: string) => {
    session.introduce(id, key, bot)
    open(teamId, bot || id ? 'dm' : undefined)
  }

  if (screen === 'splash')
    return <Splash auto={journey !== 'free'} onContinue={() => go('signin')} />
  if (screen === 'signin' || screen === 'code' || screen === 'mfa')
    return <SignIn settings={settings} screen={screen} go={go} />
  if (screen === 'workspace')
    return (
      <WorkspaceOnboarding
        user={user}
        dismissable={false}
        onClose={() => go('signin')}
        onLogout={() => go('signin')}
        onCreateWorkspace={session.create}
        pendingInvitations={session.invites}
        onAcceptInvitation={session.accept}
        onJoinDiscoverableTeam={session.join}
        onOpen={open}
      />
    )
  if (screen === 'invites')
    return (
      <>
        <Workspace session={session} screen="task" onStarted={() => go('app')} />
        <TeamInvitationsTakeover
          invitations={session.invites}
          onAcceptInvitation={session.accept}
          onRejectInvitation={session.reject}
          onClose={() => go('task')}
          onContinue={(id) => open(id)}
        />
      </>
    )
  if (screen === 'app' || screen === 'task' || screen === 'intro' || screen === 'home')
    return (
      <div data-landing={screen} className="h-dvh overflow-y-auto">
        <Workspace session={session} screen={screen} onStarted={() => go('app')} />
      </div>
    )
  if (screen === 'runtimes' || screen === 'welcome')
    return (
      <AgentSetupFlow
        key={screen}
        teamId={teamId}
        initialDone={screen === 'welcome'}
        onStep={(next) => go(next === 'complete' ? 'welcome' : 'runtimes')}
        onFinish={finish}
      />
    )

  return <AgentSetupFlow teamId={teamId} workspaceCreated createFirstBot onFinish={finish} />
}

function SignIn({
  settings,
  screen,
  go,
}: {
  settings: Settings
  screen: 'signin' | 'code' | 'mfa'
  go: (step: Step) => void
}) {
  const { login, journey } = settings

  return (
    <LoginView
      accounts={login === 'accounts' ? SAVED_ACCOUNTS : []}
      notice={
        login === 'again'
          ? 'Your session on app.ngertiin.com ended. Sign in to continue.'
          : undefined
      }
      onCancel={login === 'add' ? () => go('task') : undefined}
      preview={
        screen === 'signin'
          ? undefined
          : {
              step: screen,
              email: user.email,
              mfaToken: screen === 'mfa' ? 'preview' : undefined,
            }
      }
      onChooseAccount={() => go('task')}
      onLogin={() =>
        go(['returning', 'mfa'].includes(journey) || login === 'again' ? 'task' : 'workspace')
      }
    />
  )
}
