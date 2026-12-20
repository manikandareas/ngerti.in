import { FileArchive, History, KeyRound, Server } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Access } from './Access'
import { Field, Select, Toggle } from './Fields'
import { choices, label, useFlow } from './flow'
import { DeviceSettings } from './Settings'
import { Action, Choice, Note, Sheet } from './ui'

function Sharing() {
  const { screen, state, data, next, finish } = useFlow()
  const [history, open] = useState(false)
  const key = screen === 'shareKey'
  const [editing, edit] = useState(false)
  const computer =
    {
      privateMac: 'Mac pribadi',
      privateCloud: 'Cloud pribadi',
      mac: 'Mac tim',
      managed: 'Komputer tim',
      normal: 'Komputer sewaan',
    }[state] ?? 'Komputer tim'

  if (!editing && ['privateMac', 'privateCloud', 'managed'].includes(state))
    return <DeviceSettings manage={() => edit(true)} />
  const save = () => {
    if (key) next()
    else
      finish(
        'Akses disimpan',
        `${computer} · ${data.access}. Pemilik dan pengelola tetap punya akses.`,
      )
  }

  return (
    <Sheet
      scene="team"
      back={editing ? () => edit(false) : undefined}
      dismiss={editing ? () => edit(false) : undefined}
      title={`Akses ${key ? data.keyName : computer}`}
      detail={
        key
          ? 'Anggota yang diberi akses bisa menggunakan akun ini tanpa melihat API key.'
          : 'Bagikan hanya kepada anggota yang kamu percaya.'
      }
      actions={
        <>
          {!key && (
            <Action secondary onClick={next}>
              Tinjau perpindahan
            </Action>
          )}
          <Action
            disabled={data.access === 'Orang tertentu' && !data.members.length}
            onClick={save}
          >
            Simpan akses
          </Action>
        </>
      }
    >
      <Access />
      {!key && (
        <>
          <Note alert>
            Anggota bisa mengakses file dan sesi login yang tersimpan di komputer ini.
          </Note>
          <Button variant="ghost" size="sm" onClick={() => open(!history)}>
            <History size={15} />
            Riwayat akses
          </Button>
          {history && (
            <p className="text-[13px] text-secondary">
              Ayu Tan membuat komputer dan menjadi pemilik.
            </p>
          )}
        </>
      )}
    </Sheet>
  )
}

const allModels = 'Semua model'

function Key() {
  const { state, data, patch, next } = useFlow()
  const editing = state === 'edit'
  const [sample, setSample] = useState(false)
  const keyAction = editing ? 'Ganti API key' : 'Isi API key contoh'
  const [models, set] = useState(allModels)

  return (
    <Sheet
      scene="key"
      title={editing ? 'Edit akun tim' : 'Tambahkan akun tim'}
      detail="Biaya pemakaian mengikuti API key ini. Gunakan data contoh saja."
      actions={
        <Action
          arrow
          disabled={!data.keyName.trim() || (!editing && !sample)}
          onClick={() => {
            patch({ model: models === allModels ? '' : models })
            next()
          }}
        >
          Atur akses
        </Action>
      }
    >
      <div className="flex flex-wrap gap-3">
        <Select
          label="Penyedia"
          value={data.provider}
          set={(provider) => {
            patch({ provider })
            set(allModels)
          }}
          options={['OpenAI', 'Anthropic', 'Muse Code', 'Custom OpenAI']}
        />
        <Field label="Nama akun" value={data.keyName} set={(keyName) => patch({ keyName })} />
      </div>
      <Choice
        label={sample ? 'Key contoh terpasang' : keyAction}
        detail={editing && !sample ? 'Key saat ini tetap digunakan' : undefined}
        selected={sample}
        icon={<KeyRound size={17} />}
        onClick={() => setSample(!sample)}
      />
      <Select
        label="Akses model"
        options={
          data.provider === 'Anthropic'
            ? [allModels, 'Sonnet 4.5', 'Opus 4.5']
            : [allModels, 'GPT-5.2', 'GPT-5 mini']
        }
        value={models}
        set={set}
      />
    </Sheet>
  )
}

function Pair() {
  const { state, data, patch, next, go } = useFlow()
  const [confirmed, set] = useState(false)
  const blocked = state === 'expired' || state === 'restricted'
  const duplicate = state === 'duplicate'
  const detail =
    {
      expired: 'Kode sudah kedaluwarsa. Minta tautan baru di konsol runtime.',
      restricted:
        'Hanya admin workspace yang bisa menautkan runtime. Minta admin membuka tautan dari konsol runtime.',
    }[state] ?? 'Periksa alamat sebelum menyetujui. Kode berlaku selama 5 menit.'

  return (
    <Sheet
      scene={blocked ? 'repair' : 'computer'}
      title={confirmed ? 'Ganti koneksi yang ada?' : 'Hubungkan ke tim Studio'}
      detail={detail}
      actions={
        blocked ? (
          state === 'expired' && <Action onClick={() => go('pair')}>Simulasikan kode baru</Action>
        ) : (
          <Action
            disabled={!data.external.trim()}
            onClick={() => (duplicate && !confirmed ? set(true) : next())}
          >
            {confirmed ? 'Ganti koneksi' : 'Hubungkan runtime'}
          </Action>
        )
      }
      back={confirmed ? () => set(false) : undefined}
    >
      <Choice
        icon={<Server size={18} />}
        label="studio.example"
        detail="wss://studio.example/acp"
      />
      {!blocked && (
        <Field label="Nama di tim" value={data.external} set={(external) => patch({ external })} />
      )}
      {confirmed && (
        <Note alert>Alamat ini sudah terhubung ke Studio. Konfirmasi untuk mengganti koneksi.</Note>
      )}
    </Sheet>
  )
}

function ImportBot() {
  const { screen, data, patch, next, go, finish } = useFlow()
  const [include, set] = useState(true)
  const [schedules, allow] = useState(false)
  const destination = label(data.account ?? 'codex')

  if (screen === 'import')
    return (
      <Sheet
        scene="folder"
        title="Impor dari Grok Bot"
        detail="Pilih tujuan. Kamu bisa memeriksa isi ZIP contoh sebelum mengimpor."
        actions={
          <Action arrow onClick={next}>
            Buka ZIP contoh
          </Action>
        }
      >
        <Select
          label="Akun tujuan"
          options={choices.map(label)}
          value={destination}
          set={(value) => patch({ account: choices.find((item) => label(item) === value) })}
        />
        <Note>Akun, izin aplikasi, dan riwayat chat lengkap tidak ikut dipindahkan.</Note>
      </Sheet>
    )

  return (
    <Sheet
      scene="folder"
      title="Tinjau isi impor"
      detail={`${destination} · ${data.device}. Pratinjau berlaku selama 30 menit.`}
      actions={
        <>
          <Action secondary onClick={() => go('import')}>
            Ganti ZIP
          </Action>
          <Action
            disabled={!include}
            onClick={() =>
              finish(
                'Mochi diimpor',
                `Bot disiapkan di ${destination}. Jadwal ${schedules ? 'aktif' : 'tetap nonaktif'}.`,
              )
            }
          >
            Impor Bot
          </Action>
        </>
      }
    >
      <Choice
        icon={<FileArchive size={18} />}
        label="Mochi"
        detail="Instruksi dan 1 memori"
        selected={include}
        onClick={() => set(!include)}
      />
      <Toggle disabled={!include} checked={include && schedules} set={allow}>
        Aktifkan jadwal yang didukung. Bot dapat berjalan otomatis di akun tujuan.
      </Toggle>
    </Sheet>
  )
}

export function Team() {
  const { screen } = useFlow()

  if (screen === 'import' || screen === 'bundle') return <ImportBot />
  if (screen === 'pair') return <Pair />
  if (screen === 'addKey') return <Key />

  return <Sharing />
}
