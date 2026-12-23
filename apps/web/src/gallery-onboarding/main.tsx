import { devices, entry, invitation } from './fixtures'
import '../index.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { Scenery } from '../components/runtime/Scenery'
import { AppAlertDialog } from '../components/ui/alert-dialog'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { ToastProvider } from '../components/ui/ToastProvider'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { ThemeContext } from '../hooks/useTheme'
import { queryClient } from '../lib/query/client'
import { LoginView } from '../views/LoginView'
import { OnboardingFlow } from '../views/onboarding/OnboardingFlow'
import { Splash } from '../views/onboarding/Splash'
import { ComputerStep } from '../views/onboarding/setup/ComputerStep'
import { CreateFirstBot } from '../views/onboarding/setup/CreateFirstBot'
import { SetupScreen } from '../views/onboarding/setup/SetupChrome'
import { firstAvatar } from '../views/onboarding/setup/firstAvatar'
import { teamId, user } from './samples'
import { noop } from './transport'
import type { FirstBotSetup } from '../api/proactive'

const steps = {
  start: 'New user',
  invite: 'Invited user',
  server: 'Workspace server',
  login: 'Sign in',
  workspace: 'Workspace',
  mode: 'Computer setup',
  bridge: 'Device bridge',
  denied: 'Access denied',
  local: 'Full local',
  bot: 'First Bot',
  chat: 'Private chat',
}
const info = {
  screen: ['Screen Recording', 'See what’s on your screen, including other open windows.'],
  access: ['Accessibility', 'Click, type and switch apps on this Mac.'],
  mic: ['Microphone', 'Turn speech into a draft message.'],
  notifications: ['Notifications', 'Let you know when a background task finishes.'],
  folder: ['Project folder', 'Read and edit files in the Project folder you choose.'],
} as const
type Permission = keyof typeof info
type Grants = Partial<Record<Permission, boolean>>
function Playground() {
  const [light, setLight] = useState(true)
  const [screen, setScreen] = useState(
    (
      {
        invite: 'start',
        bridge: 'permissions',
        denied: 'permissions',
        local: 'mode',
        server: 'login',
      } as Record<string, string>
    )[entry] ?? entry,
  )
  const [grants, setGrants] = useState<Grants>(
    entry === 'denied' ? { screen: true, access: false } : {},
  )
  const [prompt, ask] = useState<Permission>()
  const [files, setFiles] = useState(true)
  const [joined, setJoined] = useState(false)
  const [editing, setEditing] = useState(false)
  const [workspace, setWorkspace] = useState('Studio Pagi')
  const [bot, setBot] = useState<FirstBotSetup>({
    name: 'Mochi',
    avatar: firstAvatar({ ears: 0, color: 0 }),
  })
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<string[]>([])
  const [task, setTask] = useState(false)
  const [intro, setIntro] = useState(entry === 'chat')
  const mode = devices.desktopMode()
  const bridge = mode === 'device_bridge'
  const local = mode === 'full_local_runtime'
  const ready = grants.screen && grants.access
  const finish = () => setScreen(editing ? 'settings' : joined ? 'chat' : 'bot')
  function requestAccess(key: Permission) {
    if (grants[key] === false) setScreen('settings')
    else if (!grants[key]) ask(key)
    else apply(key, true)
  }
  function apply(key: Permission, allowed: boolean) {
    setGrants((prev) => ({ ...prev, [key]: allowed }))
    if (allowed && screen === 'chat') {
      if (key === 'mic') setDraft('Help me plan my first week.')
      if (key === 'folder') setDraft('Summarize the files in Project.')
    }
    ask(undefined)
  }
  function row(key: Permission) {
    const [title, description] = info[key]
    const state = grants[key]
    return (
      <div key={key} className="flex items-center gap-3 py-3">
        <div className="min-w-0 grow">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="mt-1 text-[13px] leading-5 text-secondary">{description}</p>
          {state === false && <p className="mt-1 text-xs text-warning">Not allowed</p>}
        </div>
        <Button
          size="sm"
          variant="secondary"
          className={state ? 'text-success' : ''}
          onClick={() => ask(key)}
        >
          {state ? '✓ Allowed' : state === false ? 'Open settings' : 'Allow'}
        </Button>
      </div>
    )
  }
  function page() {
    if (screen === 'start') return <Splash auto onContinue={() => setScreen('login')} />
    if (screen === 'login') return <LoginView onLogin={() => setScreen('workspace')} />
    if (screen === 'workspace')
      return (
        <OnboardingFlow
          user={user}
          dismissable={false}
          onClose={noop}
          onLogout={() => setScreen('login')}
          pendingInvitations={entry === 'invite' ? [invitation] : undefined}
          onAcceptInvitation={async () => invitation.teamId}
          onJoinDiscoverableTeam={async () => {}}
          onCreateWorkspace={async (name) => {
            setWorkspace(name)
            setScreen('mode')
            return { id: teamId, name, isOwner: true, role: 'ADMINISTRATOR' }
          }}
          onFinish={() => {
            setJoined(true)
            setScreen('mode')
          }}
        />
      )
    if (screen === 'mode')
      return (
        <ComputerStep
          teamId={teamId}
          onContinue={() => {
            if (devices.desktopMode() === 'client_only') {
              finish()
            } else {
              setScreen('permissions')
            }
          }}
        />
      )
    if (screen === 'bot')
      return (
        <CreateFirstBot
          teamId={teamId}
          onFinish={(id, profile) => {
            if (profile) setBot(profile)
            setIntro(Boolean(id))
            setScreen('chat')
          }}
        />
      )
    if (screen === 'chat')
      return (
        <section className="m-auto w-full max-w-xl space-y-5">
          <header className="flex items-center gap-3">
            <AgentAvatar agentId="bot" avatar={bot.avatar} size={48} showBadge={false} animated />
            <div className="min-w-0 grow">
              <h1 className="truncate text-lg font-semibold">{bot.name}</h1>
              <p className="truncate text-sm text-secondary">{workspace} · Private chat</p>
            </div>
            <Button variant="ghost" onClick={() => setScreen('settings')}>
              Settings
            </Button>
          </header>
          {bridge && !ready && (
            <p className="text-sm text-warning">Mac control paused. Review access in Settings.</p>
          )}
          {intro && (
            <p className="rounded-xl bg-surface-sheet p-4 text-sm">
              Hi {bot.name}! Help me set up my workspace and get started.
            </p>
          )}
          <p className="text-sm">
            Welcome, Ayu! Want me to prepare a checklist for your first week?
          </p>
          {messages.map((m, i) => (
            <p key={i} className="break-words rounded-xl bg-surface-sheet p-3 text-sm">
              {m}
            </p>
          ))}
          {task ? (
            <p className="text-sm text-success">
              Checklist ready · Invite teammates, connect tools, plan your first task.
            </p>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                setTask(true)
                if (grants.notifications === undefined) ask('notifications')
              }}
            >
              Prepare in background
            </Button>
          )}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim()) {
                setMessages([...messages, draft])
                setDraft('')
              }
            }}
          >
            <Input
              className="min-w-40 flex-1"
              placeholder={'Message ' + bot.name}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button type="button" variant="ghost" onClick={() => requestAccess('mic')}>
              Dictate
            </Button>
            {local && (
              <Button type="button" variant="ghost" onClick={() => requestAccess('folder')}>
                Project folder
              </Button>
            )}
            <Button type="submit" disabled={!draft.trim()}>
              Send
            </Button>
          </form>
        </section>
      )
    const settings = screen === 'settings'
    return (
      <SetupScreen
        key={screen}
        title={settings ? 'This Mac' : ready ? 'Your Mac is ready' : 'Control this Mac'}
        subtitle={
          settings
            ? 'Review permissions for this device.'
            : bridge
              ? 'Bots on your server need both permissions to see and control this Mac. Only connect to a server you trust.'
              : 'Optional for local work. Allow both permissions if you want Bots to use apps on your screen.'
        }
        illustration={
          <div className="overflow-hidden rounded-2xl">
            <Scenery scene={settings ? 'computer' : ready ? 'done' : 'key'} />
          </div>
        }
        actions={
          settings ? (
            <Button onClick={() => setScreen('chat')}>Back to chat</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setScreen('mode')}>
                Back
              </Button>
              {ready ? (
                <Button onClick={finish}>Continue</Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    if (bridge) {
                      await devices.localRuntime({ action: 'set_mode', mode: 'client_only' })
                      queryClient.clear()
                    }
                    finish()
                  }}
                >
                  {bridge ? 'Use thin client for now' : 'Set up later'}
                </Button>
              )}
            </>
          )
        }
      >
        <div className="divide-y divide-line-control">
          {settings && (
            <div className="flex items-center justify-between py-3 text-sm">
              {bridge ? 'Device bridge' : local ? 'Full local' : 'Thin client'}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditing(true)
                  setScreen('mode')
                }}
              >
                Change mode
              </Button>
            </div>
          )}
          {(!settings || bridge || local || grants.screen !== undefined) && row('screen')}
          {(!settings || bridge || local || grants.access !== undefined) && row('access')}
          {settings && bridge && (
            <label className="flex items-center gap-3 py-3 text-sm">
              <input type="checkbox" checked={files} onChange={(e) => setFiles(e.target.checked)} />
              Allow local file transfer over Device Bridge
            </label>
          )}
          {settings && (
            <>
              {row('mic')}
              {row('notifications')}
              {local && row('folder')}
            </>
          )}
        </div>
      </SetupScreen>
    )
  }
  const theme = light ? 'light' : 'dark'
  return (
    <ThemeContext.Provider value={{ resolved: theme, preference: theme, setPreference: noop }}>
      <div className="onb-setup fixed inset-0 flex flex-col overflow-y-auto sidebar-surface px-5 pb-16 pt-12 text-main">
        {page()}
      </div>
      <nav className="fixed bottom-2 left-1/2 z-50 flex max-w-[98vw] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl border border-line-control bg-surface-sheet px-3 py-1 text-xs text-secondary shadow-sm">
        <span className="text-[11px]">{screen === 'login' ? 'Demo · 246810' : 'Playground'}</span>
        <select
          aria-label="Jump to step"
          className="min-w-0 bg-transparent text-main"
          value={entry}
          onChange={(e) => (location.search = '?step=' + e.target.value)}
        >
          {Object.entries(steps).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <Button size="sm" variant="ghost" onClick={() => location.reload()}>
          Replay
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            document.documentElement.classList.toggle('light', !light)
            setLight(!light)
          }}
        >
          {light ? 'Ink' : 'Paper'}
        </Button>
      </nav>
      {prompt && (
        <AppAlertDialog
          open
          title={
            grants[prompt] === false ? 'System Settings · ' + info[prompt][0] : info[prompt][0]
          }
          description={'macOS simulation · ' + info[prompt][1]}
          artwork={<Scenery scene="key" />}
          confirmLabel={grants[prompt] ? 'Turn off' : 'Allow'}
          cancelLabel={grants[prompt] ? 'Cancel' : 'Don’t allow'}
          onConfirm={() => apply(prompt, !grants[prompt])}
          onClose={() => {
            setGrants((previous) =>
              previous[prompt] === undefined ? { ...previous, [prompt]: false } : previous,
            )
            ask(undefined)
          }}
        />
      )}
    </ThemeContext.Provider>
  )
}
document.documentElement.classList.add('light')
queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <ToastProvider>
        <Playground />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
