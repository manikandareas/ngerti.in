import { ArrowDown, FolderGit2, Laptop, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { moveSample } from '../samples'

import { Composer, ConversationSurface, Popover } from './ConversationSurface'
import { Select, Toggle } from './Fields'
import { useFlow } from './flow'
import { FallbackSettings } from './Settings'
import { AccountRow, Action, Choice, Note, Sheet } from './ui'

function Picker() {
  const { id, patch, go } = useFlow()
  const [open, set] = useState(true)
  const choose = (destination: string, variant?: string) => {
    patch({ destination })
    go(id === 'project' ? 'project' : 'review', variant)
  }

  return (
    <ConversationSurface title="Persiapan peluncuran">
      {open && (
        <Popover label="Pindah dari Claude Code" close={() => set(false)}>
          <div className="space-y-1">
            <AccountRow account="codex" device="Studio Mac" onClick={() => choose('Studio Mac')} />
            {id === 'project' ? (
              <AccountRow
                account="codex"
                device="Cloud pribadi"
                onClick={() => choose('Cloud pribadi', 'same')}
              />
            ) : (
              <Choice
                icon={<Users size={18} />}
                label="Codex · Mac Raka"
                detail="Pemilik bisa melihat pekerjaan"
                onClick={() => choose('Mac Raka', 'shared')}
              />
            )}
          </div>
        </Popover>
      )}
      <Composer account="claude-code" choose={() => set(!open)} panel={open ? 'menu' : 'chat'} />
    </ConversationSurface>
  )
}
function Fallback() {
  const { state, patch, next, go } = useFlow()

  if (state === 'empty')
    return (
      <Sheet
        scene="repair"
        title="Belum ada akun cadangan"
        detail="Hubungkan akun lain yang bisa digunakan oleh tim."
        actions={
          <Action onClick={() => go('accounts', undefined, 'connect')}>Hubungkan akun</Action>
        }
      />
    )

  return (
    <Sheet
      scene="move"
      title="Pilih cadangan untuk tim"
      detail="Cadangan otomatis hanya berlaku untuk akun dan komputer yang sama. Perpindahan lain perlu konfirmasi."
      actions={
        <Action
          arrow
          onClick={() => {
            patch({ destination: 'Cloud pribadi' })
            next()
          }}
        >
          Simpan & tinjau
        </Action>
      }
    >
      <AccountRow account="codex" device="Cloud pribadi" selected />
    </Sheet>
  )
}
function Checkout({ blocked, retry }: { blocked: boolean; retry: () => void }) {
  const { state, route, data, patch } = useFlow()
  const { check } = moveSample(route)

  if (blocked)
    return (
      <div className="space-y-2">
        <Note alert>
          {state === 'empty'
            ? 'Belum ada Project di komputer ini. Pilih komputer lain.'
            : 'Checkout belum bisa dimuat. Periksa koneksi komputer.'}
        </Note>
        {state === 'error' && (
          <Button variant="secondary" size="sm" onClick={retry}>
            Coba lagi
          </Button>
        )}
      </div>
    )
  if (state === 'pending')
    return (
      <Choice
        icon={<FolderGit2 size={18} />}
        label="Studio Web · main"
        detail="Checkout sudah disiapkan. Lanjutkan tanpa membuat salinan baru."
      />
    )

  return (
    <div className="flex flex-wrap gap-3">
      <Select
        label="Project tujuan"
        options={check.projectDestination?.projects.map((p) => p.name) ?? []}
        value={data.project}
        set={(name) => patch({ project: name })}
      />
      <Select
        label="Checkout"
        options={['main', 'develop', 'Worktree baru']}
        value={data.branch}
        set={(branch) => patch({ branch })}
      />
    </div>
  )
}

function MoveDetails() {
  const { route } = useFlow()
  const { check } = moveSample(route)
  const [more, expand] = useState(false)

  if (!check.impact) return null

  return (
    <>
      {' '}
      <button
        className="block text-left text-[13px] font-medium text-link hover:underline"
        onClick={() => expand(!more)}
        aria-expanded={more}
      >
        {more
          ? 'Sembunyikan dampak'
          : `Lihat dampak pada ${String(check.impact.children)} Task dan ${String(check.impact.routines)} Routine`}
      </button>
      {more && (
        <Note>
          Task turunan tetap di komputer asal. Tinjau jadwal Routine setelah berpindah. Pesan yang
          gagal tidak dikirim ulang.
        </Note>
      )}
    </>
  )
}

function Impact() {
  const { state, id, screen, data, patch, next, finish, route } = useFlow()
  const shared = id === 'access' || state === 'shared'
  const grant = state === 'grant'
  const target = moveSample(route).device.deviceId === 'cloud' ? 'Cloud pribadi' : 'Studio Mac'
  const destination = shared ? 'Mac Raka' : target
  const [allow, set] = useState(false)
  const [retry, reload] = useState(false)
  const project = screen === 'project'
  const blocked = (state === 'error' && !retry) || state === 'empty'
  const submit = () => {
    patch({ destination, account: 'codex' })
    if (id === 'access' || data.oneTime)
      return finish(
        'Percakapan dipindahkan',
        `Codex · ${destination}. Pesan sebelumnya tidak dikirim ulang.`,
      )
    next()
  }

  return (
    <Sheet
      scene={project ? 'folder' : 'move'}
      title={project ? 'Pindahkan Task ke Project' : 'Tinjau perpindahan'}
      detail="Riwayat terbaru ikut saat kamu mengirim pesan berikutnya. File dan perubahan lokal tetap di komputer asal."
      actions={
        <Action disabled={blocked || (grant && !allow)} onClick={submit}>
          {project ? 'Pindahkan Task' : 'Pindahkan chat'}
        </Action>
      }
    >
      <div className="flex items-center gap-2 rounded-xl bg-surface-sunken p-3">
        <Laptop className="shrink-0" size={18} />
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="text-secondary">Claude Code · Cloud pribadi</div>
          <div className="flex items-center gap-1 font-semibold">
            <ArrowDown size={14} />
            Codex · {destination}
          </div>
        </div>
      </div>
      {project && <Checkout blocked={blocked} retry={() => reload(true)} />}
      {shared && (
        <Note alert>
          Raka bisa melihat pekerjaan ini. Nadia hanya bisa membaca percakapan setelah dipindahkan.
        </Note>
      )}
      {grant && (
        <Toggle checked={allow} set={set}>
          Saya setuju memberi Nadia akses ke komputer tujuan, termasuk file dan sesi login di
          dalamnya.
        </Toggle>
      )}
      <MoveDetails />
    </Sheet>
  )
}

function Failure() {
  const { patch, next, go } = useFlow()

  return (
    <ConversationSurface title="Persiapan peluncuran">
      <div className="rounded-xl bg-accent-primary/10 p-4">
        <p className="font-medium">Claude Code berhenti merespons</p>
        <p className="mt-1 text-[13px] text-secondary">
          Pesan belum terkirim. Kamu bisa beralih sekali atau mengatur cadangan untuk tim.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              patch({ oneTime: false })
              next()
            }}
          >
            Siapkan cadangan
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              patch({ oneTime: true })
              go('review')
            }}
          >
            Pindah sekali
          </Button>
        </div>
      </div>
      <Composer account="claude-code" locked />
    </ConversationSurface>
  )
}
export function Move() {
  const { screen } = useFlow()

  if (screen === 'failure') return <Failure />
  if (screen === 'saved') return <FallbackSettings />
  if (screen === 'picker') return <Picker />
  if (screen === 'fallback') return <Fallback />

  return <Impact />
}
