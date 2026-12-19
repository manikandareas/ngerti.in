import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { TeamInvitationsTakeover } from '../components/TeamInvitationsPanel'
import { queryClient } from '../lib/query/client'
import { LoginView as Login } from '../views/LoginView'
import { WorkspacePreview } from '../views/onboarding/flow/WorkspacePreview'
import { OnboardingFlow as Flow } from '../views/onboarding/OnboardingFlow'
import { AgentSetupFlow as Setup } from '../views/onboarding/setup/AgentSetupFlow'
import { Splash } from '../views/onboarding/Splash'

import {
  SAVED_ACCOUNTS,
  USER,
  acceptInvitation,
  createWorkspace,
  invitations,
  joinTeam,
  joinedTeamRuntimes,
  rejectInvitation,
  resetComputers,
  scenario,
  setDesktopBridge,
} from './fixtures'
import { BotPreview } from './BotPreview'
import { DesktopFrame, PreviewBoundary, WebFrame } from './frames'
import { JOURNEYS, readSettings, stepsFor } from './settings'
import { Toolbar } from './Toolbar'

import type { Settings, Step } from './settings'
import type { ReactNode } from 'react'
import './gallery.css'

/** Web and desktop differ by the Tauri bridge and the shell class main.tsx sets. */
function applyEnvironment({ mode, invites, runtimes }: Settings) {
  const desktop = mode === 'desktop'
  const html = document.documentElement

  setDesktopBridge(desktop)
  html.classList.toggle('web-shell', !desktop)
  html.classList.toggle('platform-darwin', desktop)
  scenario.invites = invites
  scenario.runtimes = runtimes
}

const initial = readSettings()

applyEnvironment(initial)

/** The app behind the takeovers, and where every journey lands. */
function AppBehind() {
  return (
    <div className="absolute inset-0 flex items-center bg-surface-canvas pl-[12%]">
      <WorkspacePreview name="Studio" user={USER} />
    </div>
  )
}

/**
 * Modals portal to <body>, outside the frame. While the preview shows one, the
 * frame's box is published so gallery.css can fit the modal into it.
 */
function useModalInFrame(frame: Settings['mode'] | null) {
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = box.current
    const html = document.documentElement

    if (!el || !frame) return
    const fit = () => {
      const rect = el.getBoundingClientRect()

      for (const key of ['top', 'left', 'width', 'height'] as const)
        html.style.setProperty(`--frame-${key}`, `${String(rect[key])}px`)
    }
    const observer = new ResizeObserver(fit)

    fit()
    html.classList.add('modal-in-frame')
    observer.observe(el)
    const stage = el.closest('main')

    if (stage) observer.observe(stage)
    window.addEventListener('resize', fit)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      html.classList.remove('modal-in-frame')
    }
  }, [frame])

  return box
}

export function Gallery() {
  const [settings, setSettings] = useState(initial)
  const [nonce, setNonce] = useState(0)
  const box = useModalInFrame(
    ['invites', 'runtimes', 'complete'].includes(settings.step) ? settings.mode : null,
  )
  const restart = (keepMode = false) => {
    resetComputers(keepMode)
    queryClient.clear()
    setNonce((n) => n + 1)
  }
  const update = (patch: Partial<Settings>) => {
    const journey = patch.journey && patch.journey !== 'free' ? JOURNEYS[patch.journey] : null
    // A journey starts from its first screen, with the account it describes.
    const next = { ...settings, ...patch, ...journey?.preset }
    const steps = stepsFor(next)

    if (
      journey ||
      !steps.includes(next.step) ||
      (next.step === 'signin' &&
        !patch.step &&
        steps[0] === 'splash' &&
        stepsFor(settings)[0] !== 'splash')
    )
      next.step = steps[0]
    if (patch.step === 'invites' && settings.journey === 'free') next.invites = 'some'
    const url = new URL(location.href)

    for (const [key, value] of Object.entries(next)) url.searchParams.set(key, value)
    history.replaceState(null, '', url)
    applyEnvironment(next)
    setSettings(next)
    // Keep the preview Mac and its sign-ins when moving between setup and its summary.
    if (
      patch.step &&
      ['runtimes', 'complete', 'app'].includes(settings.step) &&
      ['runtimes', 'complete', 'app'].includes(next.step) &&
      settings.step !== next.step
    )
      return
    restart(!!patch.runtimes)
  }
  // What the screen does next: the journey's following screen, or `fallback` outside one.
  const advance = (fallback: Step) => {
    if (settings.journey === 'free') return update({ step: fallback })
    const steps = stepsFor(settings)
    const next = steps.at(steps.indexOf(settings.step) + 1)

    if (next) update({ step: next })
  }

  // Joining without a ready runtime leads to the runtimes step; the gallery follows.
  useEffect(() => {
    joinedTeamRuntimes.current =
      settings.step === 'workspace' ? () => update({ step: 'runtimes' }) : null
  })
  const { step } = settings
  const Frame = settings.mode === 'desktop' ? DesktopFrame : WebFrame

  const preview =
    (settings.journey === 'new' || settings.journey === 'free') &&
    ['runtimes', 'complete', 'app'].includes(step)
  let screen: ReactNode

  if (step === 'splash')
    screen = <Splash auto={settings.journey !== 'free'} onContinue={() => advance('signin')} />
  else if (step === 'signin' || step === 'code' || step === 'mfa')
    screen = (
      // The sign-in screen fills its window rather than covering it.
      <div className="absolute inset-0">
        <Login
          accounts={settings.login === 'accounts' ? SAVED_ACCOUNTS : []}
          notice={
            settings.login === 'again'
              ? 'Your session on app.ngertiin.com ended. Sign in to continue.'
              : undefined
          }
          onCancel={settings.login === 'add' ? () => restart() : undefined}
          preview={
            step === 'signin'
              ? undefined
              : { step, email: USER.email, mfaToken: step === 'mfa' ? 'preview' : undefined }
          }
          onChooseAccount={() => advance('workspace')}
          onLogin={() => advance('workspace')}
        />
      </div>
    )
  else if (step === 'workspace')
    screen = (
      <Flow
        user={USER}
        dismissable={false}
        onClose={restart}
        // The app moves on to runtimes once the workspace exists; so does the gallery.
        onCreateWorkspace={async (name) => {
          const team = await createWorkspace(name)

          advance('runtimes')

          return team
        }}
        pendingInvitations={invitations()}
        onAcceptInvitation={acceptInvitation}
        onJoinDiscoverableTeam={joinTeam}
        onLogout={restart}
        // Joining finishes here: straight away when a runtime is ready, else after its own runtimes step.
        onFinish={() => update({ step: 'app' })}
      />
    )
  else if (step === 'invites')
    screen = (
      <>
        <AppBehind />
        <TeamInvitationsTakeover
          invitations={invitations()}
          onAcceptInvitation={acceptInvitation}
          onRejectInvitation={rejectInvitation}
          onClose={() => advance('app')}
          onContinue={() => advance('app')}
        />
      </>
    )
  else if (preview)
    screen = (
      <BotPreview settings={settings} go={(step) => update({ step })} fallback={<AppBehind />} />
    )
  else if (step === 'app') screen = <AppBehind />
  else
    screen = (
      <Setup
        teamId="team-new"
        workspaceCreated
        initialDone={step === 'complete'}
        onStep={settings.journey === 'free' ? (next) => update({ step: next }) : undefined}
        onFinish={() => advance('app')}
      />
    )

  return (
    <div className="grid h-dvh min-h-0 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-surface-canvas text-main">
      <Toolbar settings={settings} update={update} restart={() => restart()} />
      <main className="col-start-2 row-start-2 flex min-h-0 min-w-0 items-center justify-center p-2 sm:p-4">
        <Frame>
          {/* The flow is `fixed inset-0`; the transform makes this box its viewport. */}
          <div
            ref={box}
            className="relative min-h-0 flex-1 overflow-hidden bg-main [transform:translateZ(0)]"
          >
            <PreviewBoundary key={`${preview ? 'bot' : step}-${String(nonce)}`}>
              {screen}
            </PreviewBoundary>
          </div>
        </Frame>
      </main>
    </div>
  )
}
