export const OPTIONS = {
  journey: [
    ['free', 'Free'],
    ['new', 'New user'],
    ['invited', 'Invited'],
    ['returning', 'Returning'],
    ['inapp', 'Invited in app'],
  ],
  mode: [
    ['web', 'Web'],
    ['desktop', 'Desktop'],
  ],
  step: [
    ['signin', 'Sign in'],
    ['code', 'Code'],
    ['mfa', 'MFA'],
    ['workspace', 'Workspace'],
    ['runtimes', 'Runtimes'],
    ['complete', 'First Bot'],
    ['invites', 'Invitations'],
    ['app', 'App'],
    ['splash', 'Splash'],
  ],
  login: [
    ['first', 'First time'],
    ['accounts', 'Saved accounts'],
    ['again', 'Sign in again'],
    ['add', 'Add account'],
  ],
  invites: [
    ['none', 'New account'],
    ['some', 'Has invitations'],
  ],
  runtimes: [
    ['mixed', 'Mixed statuses'],
    ['none', 'None'],
    ['ready', 'All ready'],
  ],
} as const

export type Settings = { [K in keyof typeof OPTIONS]: (typeof OPTIONS)[K][number][0] }
export type Step = Settings['step']
type Journey = Exclude<Settings['journey'], 'free'>

/**
 * The screens each journey passes through, as the app decides them (App.tsx,
 * useWorkspaceTeamsSync, useWorkspaceTakeover). A screen covers its own inner
 * steps: sign-in goes on to the code and MFA, and runtimes go on to
 * "First Bot". Runtimes come after the workspace step, except when an invited user
 * joins an org whose VPS runtime is already online. (The "this computer is
 * ready" skip reads window.api, which the workspace client never has.)
 */
export const JOURNEYS: Record<
  Journey,
  { steps: Step[]; preset: Partial<Settings>; about: string }
> = {
  new: {
    steps: ['signin', 'workspace', 'runtimes', 'complete', 'app'],
    preset: { login: 'first', invites: 'none' },
    about: 'No team and no invitation: names a new workspace, then connects a runtime.',
  },
  invited: {
    steps: ['signin', 'workspace', 'runtimes', 'app'],
    preset: { login: 'first', invites: 'some' },
    about:
      'Signs in with the invited email; onboarding opens on the invitations. Runtimes are skipped only if the org already has a VPS runtime online.',
  },
  returning: {
    steps: ['signin', 'app'],
    preset: { login: 'accounts', invites: 'none' },
    about: 'Already has a team: signing in goes straight to the app.',
  },
  inapp: {
    steps: ['invites', 'app'],
    preset: { invites: 'some' },
    about: 'Has a team, and a new invitation arrives: it covers the app until answered.',
  },
}

export const STEP_DETAIL: Partial<Record<Step, string>> = {
  signin: 'Sign in · code · MFA',
  runtimes: 'Runtimes',
}

export function stepsFor({ mode, journey }: Settings): Step[] {
  const steps =
    journey === 'free'
      ? OPTIONS.step.map(([id]) => id).filter((id) => id !== 'splash')
      : JOURNEYS[journey].steps

  return mode === 'desktop' && steps[0] === 'signin' ? ['splash', ...steps] : steps
}

// Kept in the URL so a reload (or a shared link) opens the same screen.
export function readSettings(): Settings {
  const params = new URLSearchParams(location.search)
  const pick = <K extends keyof Settings>(key: K): Settings[K] =>
    (OPTIONS[key].find(([id]) => id === params.get(key))?.[0] ?? OPTIONS[key][0][0]) as Settings[K]

  const settings = {
    journey: pick('journey'),
    mode: pick('mode'),
    step: pick('step'),
    login: pick('login'),
    invites: pick('invites'),
    runtimes: pick('runtimes'),
  }
  const route = settings.journey === 'free' ? null : JOURNEYS[settings.journey]
  const steps = stepsFor(settings)

  if (!params.has('step') || !steps.includes(settings.step)) settings.step = steps[0]
  if (settings.step === 'invites' && !params.has('invites')) settings.invites = 'some'
  if (route && !params.has('invites') && route.preset.invites)
    settings.invites = route.preset.invites
  if (route && !params.has('login') && route.preset.login) settings.login = route.preset.login

  return settings
}
