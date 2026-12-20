import { Check, LockKeyhole, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { firstAvatar } from '../../views/onboarding/setup/firstAvatar'
import { OpeningChat } from '../OpeningChat'

import { Composer, ConversationSurface, Popover } from './ConversationSurface'
import { Select } from './Fields'
import {
  accountName,
  billing,
  chatStates,
  choices,
  issues,
  models,
  useAccount,
  useFlow,
} from './flow'
import { LoginForm } from './Login'
import { Brand, Note } from './ui'

import type { Account } from './flow'

export function ModelFields({ account }: { account: Account }) {
  const { data, patch } = useFlow()

  return (
    <Select
      label="Model"
      value={data.model || models(account)[0]}
      options={models(account)}
      set={(model) => patch({ model })}
    />
  )
}

const row =
  'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus aria-pressed:bg-state-selected'

function AccountMenu({
  select,
  connect,
  close,
}: {
  select: (item: Account) => void
  connect: () => void
  close: () => void
}) {
  const flow = useFlow()
  const { state, patch, data, go } = flow
  const pinned = state === 'pinned'
  const [device, set] = useState(pinned ? 'Cloud pribadi' : data.device)

  if (state === 'empty' || state === 'error')
    return (
      <Popover
        label={state === 'empty' ? 'Belum ada akun' : 'Daftar akun gagal dimuat'}
        close={close}
      >
        <p className="px-2 text-xs text-secondary">Drafmu tetap ada di sini.</p>
        <Button size="sm" variant="ghost" onClick={state === 'empty' ? connect : () => go('menu')}>
          {state === 'empty' ? 'Hubungkan akun' : 'Coba lagi'}
        </Button>
      </Popover>
    )
  const available: Account[] = device === 'Studio Mac' ? ['codex', 'claude-code'] : choices

  return (
    <Popover label="Pilih akun" close={close}>
      {pinned ? (
        <p className="flex gap-1 px-2 text-xs text-secondary">
          <LockKeyhole size={14} />
          Project ini hanya memakai cloud pribadi.
        </p>
      ) : (
        <label className="flex items-center justify-between gap-3 px-2 text-xs text-secondary">
          Komputer
          <select
            aria-label="Komputer"
            className="h-8 rounded-lg bg-surface-sunken px-2 font-medium text-main"
            value={device}
            onChange={(e) => set(e.target.value)}
          >
            <option>Cloud pribadi</option>
            <option>Studio Mac</option>
          </select>
        </label>
      )}
      <div className="border-y border-line-control py-1">
        {available.map((item) => (
          <button
            key={item}
            onClick={() => {
              patch({ device })
              select(item)
            }}
            className={row}
          >
            <Brand account={item} />
            <span className="min-w-0 flex-1 truncate font-medium">{accountName(item, flow)}</span>
            <span className="shrink-0 text-xs text-secondary">{billing(item)}</span>
          </button>
        ))}
      </div>
      <button
        className={row}
        onClick={() => {
          patch({ device })
          connect()
        }}
      >
        <Plus size={16} />
        Hubungkan akun lain
      </button>
    </Popover>
  )
}

function ModelMenu({ account, close }: { account: Account; close: () => void }) {
  const { data, patch } = useFlow()
  const options = models(account)
  const selected = options.includes(data.model) ? data.model : options[0]

  return (
    <Popover label="Model" close={close} model>
      <div>
        {options.map((model) => (
          <button
            className={row}
            aria-pressed={model === selected}
            key={model}
            onClick={() => patch({ model })}
          >
            {model}
            {model === selected && <Check size={15} className="ml-auto text-link" />}
          </button>
        ))}
      </div>
      <div className="space-y-2 border-t border-line-control px-1.5 pb-1 pt-2">
        <p className="text-[13px] font-medium">Penalaran</p>
        <div className="flex rounded-lg bg-surface-sunken p-1">
          {['Rendah', 'Sedang', 'Tinggi'].map((effort) => (
            <button
              key={effort}
              aria-pressed={data.effort === effort}
              className="flex-1 rounded-md px-2 py-1 text-xs aria-pressed:bg-surface-raised aria-pressed:font-medium aria-pressed:shadow-sm"
              onClick={() => patch({ effort })}
            >
              {effort}
            </button>
          ))}
        </div>
      </div>
      <Button size="sm" className="w-full" onClick={close}>
        Gunakan model
      </Button>
    </Popover>
  )
}

function chatTitle(screen: string, id: string, name: string) {
  if (screen === 'moved') return 'Persiapan peluncuran'
  if (id === 'pair') return 'Runtime terhubung'
  if (id === 'team') return 'Akun tim siap'
  if (['started', 'intro'].includes(screen)) return name

  return 'Kita kerjakan apa hari ini?'
}

export function Chat() {
  const { screen, id, state, data, patch, go } = useFlow()
  const account = useAccount()
  const [panel, show] = useState(['menu', 'model'].includes(screen) ? screen : 'chat')
  const close = () => show('chat')
  const connect = () => show('login')
  const select = (item: Account) => {
    patch({ account: item, model: '', apiKey: false })
    if (id !== 'draft') return close()
    go('model', chatStates[item])
    show('model')
  }

  if (panel === 'login')
    return (
      <LoginForm
        account="codex"
        back={close}
        onDone={() => {
          if (id === 'draft') go('model', 'codexChat')
          close()
        }}
      />
    )
  const choose = () => {
    if (panel === 'menu') return close()
    if (state === 'empty') return connect()
    if (screen === 'draft') return go('menu')
    show('menu')
  }
  const edit = () => show(panel === 'model' ? 'chat' : 'model')
  const active = ['draft', 'menu'].includes(screen) ? undefined : account
  const hero = !['started', 'intro', 'moved'].includes(screen)

  return (
    <ConversationSurface
      hero={hero}
      menu={panel !== 'chat'}
      title={chatTitle(screen, id, data.name)}
    >
      {['intro', 'started'].includes(screen) && (
        <div hidden={panel !== 'chat'}>
          <OpeningChat name={data.name} avatar={firstAvatar(data.look)} />
        </div>
      )}
      {panel === 'chat' && <ChatNotice />}
      {panel === 'menu' && <AccountMenu select={select} close={close} connect={connect} />}
      {panel === 'model' && <ModelMenu account={account} close={close} />}
      <Composer
        newTask={hero}
        account={active}
        choose={hero ? choose : undefined}
        edit={edit}
        panel={panel}
      />
    </ConversationSurface>
  )
}

function ChatNotice() {
  const { screen, state, data } = useFlow()
  const issue = issues[state]

  if (issue) return <Note alert>{issue[1]}</Note>
  if (screen === 'moved')
    return (
      <Note>
        Chat dipindahkan ke {data.destination || 'Studio Mac'}. Pesan sebelumnya tidak dikirim
        ulang.
      </Note>
    )

  return null
}
