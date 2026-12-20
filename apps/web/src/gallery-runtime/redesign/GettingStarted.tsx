import { Cloud, Plus } from 'lucide-react'
import { useState } from 'react'

import { AutoCheck } from './AutoCheck'
import { Chat, ModelFields } from './Chat'
import { accountName, chatStates, choices, issues, useAccount, useFlow } from './flow'
import { LoginForm } from './Login'
import { FirstProfile, GreetingPreview, Welcome } from './Pages'
import { Profile } from './Profile'
import { AccountRow, Action, Choice, Sheet } from './ui'

import type { Account } from './flow'

function Delayed() {
  const { data, go, id, patch } = useFlow()
  const [selecting, select] = useState(false)
  const [pending, setPending] = useState(false)

  if (pending && id === 'first')
    return (
      <LoginForm
        account="codex"
        back={() => setPending(false)}
        onDone={() => go('intro', 'personalReady')}
      />
    )
  if (pending)
    return (
      <Sheet
        scene="wait"
        title="Memeriksa akun"
        detail="Komputer pribadi siap. Kami memeriksa akses tim."
        back={() => setPending(false)}
        actions={<Action onClick={() => go('intro', 'teamReady')}>Lihat hasil</Action>}
      >
        <AutoCheck onReady={() => go('intro', 'teamReady')} />
      </Sheet>
    )

  return (
    <Welcome
      title={`Halo, aku ${data.name}!`}
      detail="Sambungkan akun AI untuk memulai chat. Kamu bisa melakukannya dari sini."
      actions={!selecting && <Action onClick={() => select(true)}>Hubungkan akun</Action>}
    >
      {selecting &&
        (id === 'workspace' ? (
          <Choice
            label="Gunakan AI tim"
            detail="Research · API key tim di cloud pribadi"
            icon={<Cloud size={19} />}
            onClick={() => {
              patch({ account: 'research', apiKey: false, model: '' })
              setPending(true)
            }}
          />
        ) : (
          <AccountRow
            account="codex"
            detail="Masuk dengan ChatGPT di cloud pribadi"
            onClick={() => {
              setPending(true)
            }}
          />
        ))}
    </Welcome>
  )
}
function AfterSetup() {
  const flow = useFlow()
  const { id, screen, state, data, patch, go, finish } = flow
  const account = useAccount()
  const [selecting, select] = useState(false)
  const newBot = screen === 'first' || (id === 'workspace' && screen === 'homeReady')
  const welcome = screen === 'welcome'
  const review =
    state === 'sameKey'
      ? 'Akun terakhir yang kamu gunakan sudah dipilih. Periksa sebelum mulai.'
      : 'Periksa akun sebelum mengirim pesan pertama.'
  const canChoose = state === 'several' || welcome || (state === 'normal' && id === 'first')
  const choose = (value: Account) => {
    patch({ account: value, model: '', apiKey: false })
    select(false)
  }
  const start = () => {
    if (welcome)
      return finish('Chat dimulai', `Kamu terhubung dengan ${accountName(account, flow)}.`)
    if (screen === 'intro' || newBot) go('intro', chatStates[account])
    else go('started', chatStates[account])
  }

  return (
    <Welcome
      title={newBot ? `Mulai bersama ${data.name}` : `Chat dengan ${data.name}`}
      detail={newBot ? 'Pilih akun dan model untuk pesan pertama.' : review}
      actions={
        <>
          {newBot && (
            <Action secondary onClick={() => go('intro', 'later')}>
              Atur nanti
            </Action>
          )}
          {welcome && (
            <Action
              secondary
              onClick={() => finish('Workspace siap', 'Kamu bisa memulai chat dari Home.')}
            >
              Buka workspace
            </Action>
          )}
          <Action arrow onClick={start}>
            {newBot ? 'Buat & mulai chat' : 'Mulai chat'}
          </Action>
        </>
      }
    >
      <AccountRow
        account={account}
        device={data.device}
        onClick={canChoose ? () => select(!selecting) : undefined}
      />
      {selecting && (
        <div
          data-popup="account"
          className="space-y-1 rounded-xl border border-line-control bg-surface-raised p-2 shadow-sm"
        >
          {choices.map((item) => (
            <AccountRow
              key={item}
              account={item}
              selected={account === item}
              onClick={() => choose(item)}
            />
          ))}
        </div>
      )}
      <ModelFields account={account} />
      {!welcome && <GreetingPreview />}
    </Welcome>
  )
}

function Pending() {
  const { screen, state, id, go, patch } = useFlow()
  const [title, detail, button] = issues[state] ?? [
    'Sambungkan kembali Claude Code',
    'Masuk lagi dengan akun yang tersimpan untuk memulai chat.',
    'Hubungkan lagi',
  ]
  const [signing, signIn] = useState(false)
  const target = screen === 'pendingBot' ? 'restoredBot' : screen
  const retry = () => {
    if (screen === 'intro') {
      patch({ account: state === 'reconnect' ? 'claude-code' : 'research' })

      return go('intro', 'normal')
    }
    if (screen === 'pendingBot')
      return go(target, state === 'reconnect' ? 'claudeChat' : 'teamChat')
    go(target)
  }

  if (signing) return <LoginForm account="claude-code" onDone={retry} back={() => signIn(false)} />

  return (
    <Welcome
      title={title}
      detail={detail}
      actions={
        <>
          {['workspace', 'first'].includes(id) && screen !== 'intro' && (
            <Action secondary onClick={() => go('intro', 'later')}>
              Atur nanti
            </Action>
          )}
          <Action onClick={state === 'reconnect' ? () => signIn(true) : retry}>{button}</Action>
        </>
      }
    />
  )
}

export function GettingStarted() {
  const { screen, data, go, next, state } = useFlow()

  if (screen === 'firstEmpty' || screen === 'workspace') return <FirstProfile />
  if (screen === 'bot' || screen === 'resumeBot') return <Profile />
  if (state === 'later') return <Delayed />
  if (screen === 'home')
    return (
      <Welcome
        title={`Halo, aku ${data.name}!`}
        detail="Aku bisa membantu merangkum dokumen dan menyiapkan pekerjaanmu. Hubungkan akun AI untuk mulai chat."
        actions={
          <Action arrow onClick={next}>
            Hubungkan akun
          </Action>
        }
      />
    )
  if (screen === 'intro' && state.endsWith('Chat')) return <Chat />
  if (issues[state] || state === 'reconnect') return <Pending />
  if (state === 'empty')
    return (
      <Welcome
        title="Belum ada akun"
        detail="Hubungkan akun sekarang atau buat Bot dan lanjutkan nanti."
        actions={
          <Action secondary onClick={() => go('intro', 'later')}>
            Atur nanti
          </Action>
        }
      >
        <Choice label="Hubungkan akun" icon={<Plus size={17} />} onClick={() => go('accounts')} />
      </Welcome>
    )

  return <AfterSetup />
}
