export const OPTIONS = {
  journey: [
    ['new', 'New user · Team AI'],
    ['personal', 'New user · Personal'],
    ['later', 'Set up later'],
    ['invited', 'Invited user'],
    ['returning', 'Saved account'],
    ['mfa', 'Sign in again · MFA'],
    ['inapp', 'Invited in app'],
    ['home', 'Continue from Home'],
    ['recovery', 'Resume computer'],
    ['setup', 'Computer setup'],
    ['free', 'All screens'],
  ],
  mode: [
    ['web', 'Web'],
    ['desktop', 'Desktop'],
  ],
  step: [
    ['splash', 'Splash'],
    ['signin', 'Sign in'],
    ['code', 'Email code'],
    ['mfa', 'Authenticator'],
    ['workspace', 'Workspace'],
    ['complete', 'First Bot'],
    ['connect', 'Connect computer'],
    ['checking', 'Check access'],
    ['accounts', 'Choose provider'],
    ['authorize', 'Sign in to Codex'],
    ['review', 'Account & model'],
    ['intro', 'Private chat'],
    ['home', 'Home'],
    ['ready', 'Start chat'],
    ['app', 'First message'],
    ['invites', 'Invitations'],
    ['runtimes', 'Computer setup'],
    ['welcome', 'Workspace ready'],
    ['task', 'New Task'],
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
    ['none', 'None installed'],
    ['ready', 'All ready'],
  ],
  access: [
    ['team', 'Team AI available'],
    ['personal', 'No computer'],
    ['signedOut', 'Needs sign-in'],
    ['research', 'Research · Team key'],
    ['codex', 'Codex connected'],
    ['several', 'Multiple accounts'],
    ['retry', 'Account load error'],
    ['models', 'Model load error'],
  ],
} as const

export type Settings = { -readonly [K in keyof typeof OPTIONS]: (typeof OPTIONS)[K][number][0] }
export type Step = Settings['step']
type Journey = Exclude<Settings['journey'], 'free'>

const create = ['signin', 'code', 'workspace', 'complete'] as const

export const JOURNEYS: Record<
  Journey,
  { steps: Step[]; preset: Partial<Settings>; about: string }
> = {
  new: {
    steps: [...create, 'connect', 'checking', 'review', 'app'],
    preset: { access: 'team' },
    about: 'Name a workspace and its first Bot. Use team AI on a private cloud computer.',
  },
  personal: {
    steps: [...create, 'accounts', 'authorize', 'review', 'app'],
    preset: { access: 'signedOut' },
    about: 'Connect a personal account on an existing computer while creating your first Bot.',
  },
  later: {
    steps: [...create, 'intro', 'connect', 'checking', 'accounts', 'authorize', 'ready', 'app'],
    preset: { access: 'personal' },
    about: 'Create a Bot without sending a message. Connect from the private chat when ready.',
  },
  invited: {
    steps: ['signin', 'code', 'workspace', 'intro', 'connect', 'checking', 'ready', 'app'],
    preset: { invites: 'some', access: 'team' },
    about: 'Join an invited or discoverable workspace. You can connect an account from the chat.',
  },
  returning: {
    steps: ['signin', 'task'],
    preset: { login: 'accounts', access: 'several' },
    about: 'Continue with a saved account. This example opens New Task in an existing workspace.',
  },
  mfa: {
    steps: ['signin', 'code', 'mfa', 'task'],
    preset: { login: 'again', access: 'codex' },
    about: 'Verify the email and a second factor to return to an existing workspace.',
  },
  inapp: {
    steps: ['invites', 'task'],
    preset: { invites: 'some', access: 'several' },
    about: 'Open a joined team or choose Later to stay in the current workspace.',
  },
  home: {
    steps: ['home', 'connect', 'checking', 'ready', 'app'],
    preset: { access: 'team' },
    about: 'Return to a Bot waiting for setup. Review the account before starting its chat.',
  },
  recovery: {
    steps: ['home', 'ready', 'app'],
    preset: { access: 'research' },
    about: 'Wake the private computer and confirm the saved account before chatting.',
  },
  setup: {
    steps: ['runtimes', 'welcome', 'app', 'task'],
    preset: { access: 'personal' },
    about:
      'Explore standalone computer setup. On Desktop, choose Full local to see local providers.',
  },
}

export const HINTS: Record<Step, string> = {
  splash: 'A fresh Desktop sign-in plays the intro unless reduced motion is enabled.',
  signin: 'Try ayu@studio.example or choose a social sign-in to skip the email code.',
  code: 'Enter any six digits. The gallery does not send email.',
  mfa: 'Enter any six digits to simulate a second factor.',
  workspace: 'Create a workspace or pick the teams you want to join.',
  complete: 'Personalize your Bot. Connect an account now or create it without one.',
  connect: 'Choose a computer. Cloud setup and account checks run locally in this preview.',
  checking: 'Wait for the private computer to report its available accounts.',
  accounts: 'Choose Codex to try the sign-in flow.',
  authorize: 'Open ChatGPT to simulate approval here. No real sign-in is needed.',
  review: 'Check the model. Create & start chat sends the opening message immediately.',
  intro: 'No message has been sent. Choose Connect account to continue.',
  home: 'Finish setting up the Bot from Home.',
  ready: 'Connecting alone sends nothing. Select Start chat to send the introduction.',
  app: 'The opening message and reply are simulated.',
  invites: 'Accept, decline or postpone the invitation.',
  runtimes: 'Choose a computer or skip setup for now.',
  welcome: 'Review the available accounts or open the workspace.',
  task: 'Try the island or choose a suggestion to fill the draft.',
}

export function stepsFor({ mode, journey, access }: Settings): Step[] {
  if (journey === 'free')
    return OPTIONS.step.map(([id]) => id).filter((id) => id !== 'splash' || mode === 'desktop')
  let steps = JOURNEYS[journey].steps

  if (journey === 'later') {
    if (access === 'team') steps = steps.filter((id) => id !== 'accounts' && id !== 'authorize')
    else if (access === 'signedOut')
      steps = steps.filter((id) => id !== 'connect' && id !== 'checking')
    else if (access !== 'personal')
      steps = steps.filter(
        (id) => !['intro', 'connect', 'checking', 'accounts', 'authorize'].includes(id),
      )
  }

  return mode === 'desktop' && steps[0] === 'signin' ? ['splash', ...steps] : steps
}

export function presets(journey: Settings['journey']): Partial<Settings> {
  if (journey === 'free') return {}

  return { login: 'first', invites: 'none', ...JOURNEYS[journey].preset }
}

// Preserve links from the previous gallery, including its separate computer screen.
export function readSettings(search = location.search): Settings {
  const params = new URLSearchParams(search)
  const pick = <K extends keyof Settings>(key: K): Settings[K] =>
    (OPTIONS[key].find(([id]) => id === params.get(key))?.[0] ?? OPTIONS[key][0][0]) as Settings[K]
  const journey = params.has('step') && !params.has('journey') ? 'free' : pick('journey')
  const preset = presets(journey)
  const option = <K extends 'login' | 'invites' | 'access'>(key: K) =>
    params.has(key) ? pick(key) : (preset[key] ?? pick(key))
  const settings: Settings = {
    journey,
    mode: pick('mode'),
    step: pick('step'),
    login: option('login'),
    invites: option('invites'),
    runtimes: pick('runtimes'),
    access: option('access'),
  }

  if (settings.step === 'runtimes' && journey !== 'free') settings.journey = 'setup'
  if (settings.step === 'app' && ['returning', 'mfa', 'inapp'].includes(journey))
    settings.step = 'task'
  if (settings.step === 'invites') settings.invites = 'some'
  const steps = stepsFor(settings)

  if (!params.has('step') || !steps.includes(settings.step)) settings.step = steps[0]

  return settings
}
