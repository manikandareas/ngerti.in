import { Redesign } from './redesign/App'
import { QueryClientProvider } from '@tanstack/react-query'
import { BatteryFull, Signal, Wifi } from 'lucide-react-native'
import { Fragment, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Dialog, back, go, send, params } from './rn'
import { queryClient, review, screen, useConversations } from './fixtures'
import { copy } from '../src/copy'
import { Gate } from '../src/features/shell/gate'
import { LockGate } from '../src/features/shell/lock-gate'
import { newTask } from '../src/features/talk/new-task'
import { Overlay } from '../src/features/talk/overlay'
import { seated } from '../src/features/talk/who'
import Share from '../app/share'
import { Home } from '../src/features/chat/home'
import { ProjectFiles } from '../src/features/code/project-files'
import { WorkspaceFrame } from '../src/features/shell/workspace'
import { Dock, Tab } from '../src/features/shell/tab-bar'
import { Chats } from '../src/features/chat/list'
import { ChatScreen } from '../src/features/chat/screen'
import { Work } from '../src/features/work/work'
import { CodeTasks } from '../src/features/code/list'
import { Deck } from '../src/features/deck/deck'
import { TaskSheet } from '../src/features/talk/task-sheet'
import { Connect } from '../src/features/connect/connect'
import { Review } from '../src/features/review/screen'
import { ShipSheet } from '../src/features/review/ship-sheet'
import { TerminalScreen } from '../src/features/terminal/screen'
import { RemoteScreen } from '../src/features/remote/screen'
import { Search } from '../src/features/search/search-page'
import { BotPage } from '../src/features/bots/bot-page'
import { NewBot } from '../src/features/bots/new-bot'
import { Account } from '../src/features/account/account-page'
import { Audit } from '../src/features/account/audit-page'
import { Computers } from '../src/features/account/computers-page'
import { Members } from '../src/features/account/members-page'
import { Market } from '../src/features/account/market-page'
import { FilesPage } from '../src/features/account/files-page'
import { Logins } from '../src/features/account/logins-page'
import { Memory } from '../src/features/account/memory-page'
import { Security } from '../src/features/account/security-page'
import { Usage } from '../src/features/account/usage-page'
import { SnackHost } from '../src/kit/snack'
import Notifications from '../app/account/notifications'
import Kit from '../app/kit'

const tabs = ['home', 'work', 'code']
const pages = {
  home: Home,
  'code-files': () => <ProjectFiles id="task" />,
  chats: Chats,
  code: CodeTasks,
  work: Work,
  search: Search,
  'new-bot': NewBot,
  account: Account,
  computers: Computers,
  market: Market,
  files: FilesPage,
  logins: Logins,
  memory: Memory,
  usage: Usage,
  members: Members,
  audit: Audit,
  notifications: Notifications,
  security: Security,
  kit: Kit,
  'kit-sheet': Kit,
  share: Share,
  'signed-out': Gate,
  update: Gate,
}
const page =
  {
    document: 'home',
    drawer: 'home',
    'new-chat': 'home',
    'new-group': 'home',
    'new-code': 'code',
    'code-search': 'code',
    'code-filter': 'code',
    routines: 'work',
    runtime: 'new-bot',
    welcome: 'home',
    empty: 'home',
    locked: 'home',
    voice: 'home',
    microphone: 'home',
    loading: 'chats',
    error: 'chats',
    'chat-swipe': 'chats',
    'code-swipe': 'code',
    'routine-swipe': 'work',
    'memory-swipe': 'memory',
    'cancel-invite': 'members',
    'member-remove': 'members',
    'sign-out': 'account',
    'device-out': 'security',
    protected: 'logins',
    'skill-remove': 'market',
    'goal-stop': 'work',
    offline: 'home',
    servers: 'home',
    compose: 'home',
    board: 'work',
    boards: 'work',
    ticket: 'work',
    move: 'work',
    goals: 'work',
    'goal-menu': 'work',
    invite: 'members',
    remove: 'account',
    skills: 'market',
  }[screen] ?? screen
const tabbed = tabs.includes(page)
const words = copy()
if (screen === 'compose')
  newTask.write({ text: 'Tolong buat pengumuman peluncuran Studio untuk pelanggan kita.' })
// A leading ! holds a control, ~ reveals its swipe action. Other steps are taps.
const opens = {
  document: [words.chat.readDraft],
  'kit-sheet': ['Buka sheet'],
  'code-comment': [words.review.comment],
  access: [words.chat.add, 'Full Access'],
  viewer: ['Mochi.png'],
  reply: ['!Draf sudah siap', words.chat.reply],
  attached: [words.chat.add, words.chat.files],
  'sign-out': [words.servers.leaveServer('Studio Kecil')],
  'goal-stop': ['!Capai 200', words.work.stop],
  'chat-swipe': ['~Aria'],
  'code-swipe': [words.mobile.run, '~Tambahkan filter periode'],
  'routine-swipe': ['~Rekap penjualan harian'],
  'memory-swipe': ['~Preferensi bahasa'],
  'cancel-invite': ['~dita@example.test'],
  'member-remove': ['~Ayu Pratama', words.members.remove],
  'device-out': ['~MacBook Pro', words.security.out],
  'skill-remove': [words.market.skills, '~Riset pasar', words.market.remove],
  drawer: [words.mobile.menu],
  'new-chat': [words.mobile.start],
  'new-group': [words.mobile.menu, words.mobile.newGroup],
  'new-code': [words.mobile.newCode, words.mobile.project, 'Studio Web'],
  'code-filter': [words.mobile.filter],
  'code-search': [words.search.title],
  runtime: [words.mobile.runtime],
  model: ['Codex'],
  servers: [words.mobile.menu, words.servers.change],
  add: [words.chat.add],
  'team-add': [words.chat.add],
  mention: [words.chat.add, words.chat.mention],
  hold: ['!Draf sudah siap'],
  failed: ['!Kirim pratinjau'],
  more: [words.bot.more],
  rename: [words.bot.more, words.bot.rename],
  instructions: [words.bot.instructions],
  archive: [words.bot.more, words.bot.archive],
  boards: ['Peluncuran Studio'],
  ticket: ['STU-24'],
  move: ['!STU-24'],
  'goal-menu': ['!Capai 200'],
  invite: [words.members.invite],
  remove: [words.account.remove],
  skills: [words.market.skills],
}

// Open internal sheets through their real controls, including nested and long-press actions.
function openControl([step, ...rest], report, tries = 0) {
  const name = step.replace(/^[!~]/, '')
  const selector = step.startsWith('~')
    ? '[data-swipe]'
    : '[role="button"],[role="radio"],[role="tab"],[aria-label]'
  const targets = [...document.querySelectorAll(selector)].reverse()
  const target =
    targets.find((node) => node.getAttribute('aria-label') === name || node.textContent === name) ??
    targets.find((node) =>
      [node.getAttribute('aria-label'), node.textContent].some((text) => text?.includes(name)),
    )
  if (!target) {
    if (tries < 25) return setTimeout(() => openControl([step, ...rest], report, tries + 1), 35)
    return report('Kontrol tidak ditemukan — ' + name)
  }
  if (step.startsWith('!'))
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  else if (step.startsWith('~')) target.dispatchEvent(new CustomEvent('preview-swipe'))
  else if (step === words.mobile.start || step === words.mobile.newCode) {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  } else target.click()
  queueMicrotask(() => (rest.length ? openControl(rest, report) : report()))
}
function Voice() {
  const bots = useConversations().data.filter((row) => row.avatar)
  return (
    <Overlay
      state={screen === 'voice' ? 'hearing' : 'refused'}
      text="Ringkas penjualan minggu ini"
      first={bots[0]}
      seats={seated(bots)}
      aim={{ get: () => 2 }}
      aimed={2}
      level={{ get: () => 0.7 }}
      onClose={back}
      onWrite={() => go('compose')}
    />
  )
}
function Page() {
  const Component = pages[page]
  if (Component)
    return (
      <Component
        first={
          ['board', 'boards', 'ticket', 'move'].includes(screen)
            ? 'board'
            : ['goals', 'goal-menu', 'goal-stop'].includes(screen)
              ? 'goals'
              : ['routine-swipe', 'routines'].includes(screen)
                ? 'routines'
                : 'today'
        }
      />
    )
  if (
    ['scan', 'address', 'email', 'password', 'code-entry', 'second', 'confirm', 'ready'].includes(
      screen,
    )
  )
    return <Connect onClose={back} onDone={() => go('home')} />
  if (['decision', 'permission', 'signin', 'cleared', 'multi', 'plan', 'danger'].includes(screen))
    return (
      <Deck
        onClose={() =>
          go(screen === 'cleared' && params.get('journey') === 'task' ? 'result' : 'home')
        }
      />
    )
  if (['bot', 'model', 'more', 'rename', 'archive', 'instructions'].includes(screen))
    return <BotPage id="mochi" />
  if (['review', 'ship', 'code-comment'].includes(screen))
    return (
      <>
        <Review id="task" />
        {screen === 'ship' && (
          <ShipSheet
            open
            id="task"
            title="Perbarui tampilan laporan"
            review={review}
            comments={[]}
            onClose={back}
            onSent={back}
            onShipped={back}
          />
        )}
      </>
    )
  if (screen === 'terminal') return <TerminalScreen id="task" />
  if (['remote', 'control'].includes(screen)) return <RemoteScreen owner={{ sessionId: 'mochi' }} />
  const chat = ['team', 'team-add', 'mention', 'group-status', 'delegation'].includes(screen)
    ? 'team'
    : ['aria', 'run', 'queue', 'events'].includes(screen)
      ? 'aria'
      : screen === 'code-status'
        ? 'task'
        : ['task', 'kiko'].includes(screen)
          ? screen
          : 'mochi'
  return (
    <ChatScreen
      id={chat}
      showRun={['run', 'bot-status', 'code-status', 'group-status'].includes(screen)}
    />
  )
}
function Preview() {
  const Frame = tabbed || page === 'chats' ? WorkspaceFrame : Fragment
  useEffect(() => {
    const stop = newTask.subscribe(() => {
      if (newTask.now().open && screen !== 'compose' && params.get('journey') === 'task')
        go('compose')
    })
    const report = (error) => send({ ready: screen, error })
    if (opens[screen]) queueMicrotask(() => openControl(opens[screen], report))
    else report()
    return stop
  }, [])
  return (
    <QueryClientProvider client={queryClient}>
      <Frame>
        <Page />
        {tabbed && (
          <Dock active={page === 'home' ? 'chats' : page}>
            {tabs.map((name) => (
              <Tab
                key={name}
                name={name === 'home' ? 'chats' : name}
                badge={name === 'work' && !['empty', 'welcome', 'cleared'].includes(screen) ? 1 : 0}
                isFocused={name === page}
                onPress={() => go(name)}
              />
            ))}
          </Dock>
        )}
      </Frame>
      <TaskSheet />
      {screen === 'locked' && <LockGate />}
      {['voice', 'microphone'].includes(screen) && <Voice />}
      {!screen.startsWith('kit') && <SnackHost overTabs={tabbed} />}
      <Dialog />
    </QueryClientProvider>
  )
}
function SystemBar() {
  return (
    <div className="system" aria-hidden="true">
      <span>9:41</span>
      <Signal size={16} />
      <Wifi size={16} />
      <BatteryFull size={21} />
    </div>
  )
}
function fail(error) {
  send({ ready: screen, error: String(error) })
  document.getElementById('root').innerText = String(error)
  console.error(error)
}
window.addEventListener('unhandledrejection', (e) => fail(e.reason))
createRoot(document.getElementById('root'), { onUncaughtError: fail }).render(
  <>
    {params.get('design') === 'next' ? <Redesign /> : <Preview />}
    <SystemBar />
  </>,
)
