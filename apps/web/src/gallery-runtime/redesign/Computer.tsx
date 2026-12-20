import { Check, Cloud, Laptop, Monitor, Server, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Access } from './Access'
import { AutoCheck } from './AutoCheck'
import { Field, Select } from './Fields'
import { useFlow } from './flow'
import { Welcome } from './Pages'
import { Action, Choice, CopyCode, Note, Sheet } from './ui'

function CloudChoice({
  team,
  starting,
  choose,
}: {
  team: boolean
  starting: boolean
  choose: () => void
}) {
  const name = starting ? 'Hubungkan akun' : 'Cloud pribadi'

  return (
    <Choice
      icon={team ? <Users size={19} /> : <Cloud size={19} />}
      label={team ? 'Gunakan AI tim' : name}
      detail={team ? 'Research · API key tim' : 'Bot tetap aktif saat laptop mati.'}
      onClick={choose}
    />
  )
}

function Location() {
  const { id, go, next, patch, screen, state } = useFlow()
  const team = ['workspace', 'home'].includes(id)
  const cloud = () => {
    patch({ device: 'Cloud pribadi', checking: true })
    if (['desktop', 'join'].includes(id)) go('computer', undefined, 'cloud')
    else next()
  }
  const local = () => (id === 'desktop' ? next() : go('local', undefined, 'desktop'))
  const own = () => (id === 'join' ? next() : go('join', undefined, 'join'))
  const laptop = [id, state].includes('desktop')
  const starting = screen === 'onboarding'
  const title = team ? 'Tim menyediakan akses AI' : 'Di mana Bot bekerja?'
  const Surface = starting ? Welcome : Sheet

  return (
    <Surface
      scene={laptop ? 'computer' : 'cloud'}
      title={starting ? 'Cara menggunakan Ngertiin' : title}
      detail={
        team
          ? 'Pakai akun tim di cloud pribadimu. Kamu tidak perlu masuk dengan akun lain.'
          : 'Pilih berdasarkan kapan Bot perlu aktif dan di mana file disimpan.'
      }
    >
      <div className="space-y-2">
        {laptop && (
          <Choice
            icon={<Monitor size={19} />}
            label="Mac ini"
            detail="Gunakan file lokal saat Mac menyala."
            onClick={local}
          />
        )}
        {id === 'rent' && (
          <Choice
            icon={<Server size={19} />}
            label="Sewa dari Ngertiin"
            detail="Gunakan kapasitas komputasi paket tim."
            onClick={next}
          />
        )}
        {id === 'join' && (
          <Choice
            icon={<Laptop size={19} />}
            label="Komputer sendiri"
            detail="Tautkan laptop atau server dengan kode sekali pakai."
            onClick={own}
          />
        )}
        {id !== 'rent' && <CloudChoice team={team} starting={starting} choose={cloud} />}
        {id !== 'join' && !starting && (
          <Choice
            icon={<Laptop size={19} />}
            label="Komputer sendiri"
            detail="Gunakan laptop atau server yang kamu kelola."
            onClick={own}
          />
        )}
      </div>
    </Surface>
  )
}

function Rent() {
  const { data, patch, next } = useFlow()
  const [size, set] = useState('Kecil · 2 vCPU · 4 GiB')
  const sizes = ['Kecil · 2 vCPU · 4 GiB', 'Sedang · 4 vCPU · 8 GiB', 'Besar · 8 vCPU · 16 GiB']
  const capacity = [2, 4, 8][sizes.indexOf(size)]

  return (
    <Sheet
      scene="cloud"
      title="Atur komputer sewaan"
      detail="Komputer yang aktif memakai kapasitas tim. Jeda komputer saat tidak digunakan."
      actions={
        <Action
          onClick={next}
          disabled={
            !data.device.trim() || (data.access === 'Orang tertentu' && !data.members.length)
          }
        >
          Buat komputer
        </Action>
      }
    >
      <Field label="Nama komputer" value={data.device} set={(device) => patch({ device })} />
      <div className="space-y-2">
        <Select label="Ukuran" value={size} set={set} options={sizes} />
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-sm ${i < capacity ? 'bg-accent-primary' : 'bg-line-control'}`}
            />
          ))}
        </div>
        <p className="text-xs text-secondary">Tersisa {8 - capacity} dari 8 vCPU setelah dibuat.</p>
      </div>
      <Access />
    </Sheet>
  )
}

export function Computer() {
  const { screen, next, data, go } = useFlow()

  if (screen === 'rent') return <Rent />
  if (screen === 'setup')
    return (
      <Sheet
        scene="computer"
        title={`Siapkan tempat kerja ${data.name}`}
        detail="Tambahkan komputer untuk menjalankan Bot. Profilmu sudah tersimpan."
        actions={
          <Action arrow onClick={next}>
            Tambah komputer
          </Action>
        }
      />
    )
  if (screen === 'join')
    return (
      <Sheet
        scene="computer"
        title="Tautkan komputer sendiri"
        detail="Jalankan perintah di terminal komputer tujuan. Di sini kamu cukup mencoba tombol simulasi."
        actions={<Action onClick={next}>Simulasikan koneksi</Action>}
      >
        <CopyCode value="ngertiin connect --join DEMO-ONLY" />
        <Note>
          Contoh saja. Kode asli berlaku sekali selama satu jam. Jangan bagikan kode kepada orang
          lain.
        </Note>
      </Sheet>
    )
  if (screen === 'local')
    return (
      <Sheet
        scene="computer"
        title="Aktifkan layanan di Mac"
        detail="Bot bisa memakai akun dan file lokal selama Mac ini aktif."
        actions={<Action onClick={next}>Aktifkan layanan</Action>}
      >
        <Choice label="Studio Mac" icon={<Monitor size={18} />} detail="Layanan belum aktif" />
        <Button variant="ghost" size="sm" onClick={() => go('registered', 'list')}>
          Cek lagi
        </Button>
      </Sheet>
    )
  if (screen === 'waiting' || screen === 'homeCheck') {
    const waiting = screen === 'waiting'

    return (
      <Sheet
        scene="wait"
        title={waiting ? 'Menyiapkan cloud pribadi' : 'Memeriksa akses tim'}
        detail={
          waiting
            ? 'Bot bisa bekerja di cloud meski laptopmu mati.'
            : 'Jika tim sudah menyediakan akun, kamu bisa langsung memilih model.'
        }
        actions={
          <Action arrow onClick={next}>
            {waiting ? 'Cek koneksi' : 'Lihat hasil'}
          </Action>
        }
      >
        {data.checking && <AutoCheck onReady={next} />}
        <div className="space-y-2 rounded-xl bg-surface-sunken p-3 text-[13px]">
          <p className="flex items-center gap-2">
            <Check size={16} className="text-status-success" />{' '}
            {waiting ? 'Komputer dibuat' : 'Cloud pribadi siap'}
          </p>
          <p className="flex items-center gap-2">
            <span className="mx-0.5 size-3 rounded-full border-2 border-line-control border-t-line-focus motion-safe:animate-spin" />
            {waiting ? 'Menghubungkan komputer…' : 'Memeriksa akun yang tersedia…'}
          </p>
        </div>
      </Sheet>
    )
  }

  return <Location />
}
