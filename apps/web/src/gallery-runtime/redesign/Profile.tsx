import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Button } from '../../components/ui/button'

import { Field } from './Fields'
import { useFlow } from './flow'
import { AccountRow, Action, Sheet } from './ui'

const faces = [
  '07-ada',
  '01-vermeer-girl',
  '02-leonardo',
  '03-mona-lisa',
  '09-frida',
  '10-van-gogh',
]

export function Profile() {
  const { screen, state, data, patch, next, go, finish } = useFlow()
  const [editing, edit] = useState(false)
  const create = screen === 'resumeBot'
  const valid = Boolean(data.name.trim())
  const submit = () =>
    create
      ? finish(`${data.name} siap`, 'Bot baru sudah terhubung dengan akun yang kamu pilih.')
      : next()
  let title = state === 'chief' ? 'Tambahkan Bot untuk tim' : 'Buat Bot baru'

  if (create) title = 'Bot siap dibuat'
  const primary = create ? 'Buat Bot' : 'Pilih akun'

  return (
    <Sheet
      scene="hello"
      title={title}
      detail="Beri nama agar Bot mudah dikenali di workspace."
      actions={
        <Action arrow={!create} disabled={!valid} onClick={submit}>
          {primary}
        </Action>
      }
    >
      <div className="flex items-end gap-3">
        <button
          className="group relative mb-0.5 rounded-full focus-visible:ring-2 focus-visible:ring-line-focus"
          aria-label="Ganti wajah"
          aria-expanded={editing}
          onClick={() => edit(!editing)}
        >
          <AgentAvatar
            agentId="prototype"
            size={52}
            avatar={data.avatar}
            avatarBackground="peach"
            showBadge={false}
          />
          <span className="absolute -bottom-0.5 -right-1 rounded-full border border-line-control bg-surface-sheet p-0.5 group-hover:bg-surface-sunken">
            <ChevronDown size={14} />
          </span>
        </button>
        <Field label="Nama Bot" value={data.name} set={(name) => patch({ name })} />
      </div>
      {editing && (
        <div className="flex flex-wrap justify-between gap-1 rounded-xl bg-surface-sunken p-2">
          {faces.map((face) => (
            <button
              key={face}
              className="rounded-full hover:bg-state-hover aria-pressed:ring-2 aria-pressed:ring-accent-primary"
              aria-pressed={data.avatar === face}
              aria-label={face.slice(3).replaceAll('-', ' ')}
              onClick={() => {
                patch({ avatar: face })
                edit(false)
              }}
            >
              <AgentAvatar agentId="prototype" avatar={face} size={36} showBadge={false} />
            </button>
          ))}
        </div>
      )}
      {create && (
        <AccountRow
          account={data.account ?? 'codex'}
          device={data.device}
          onClick={() => go('accounts')}
        />
      )}
      {screen === 'bot' && (
        <Button variant="ghost" size="sm" onClick={() => go('import', undefined, 'import')}>
          Impor dari Grok Bot
        </Button>
      )}
    </Sheet>
  )
}
