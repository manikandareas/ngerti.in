import { useState } from 'react'
import {
  Archive,
  ArrowRight,
  Bell,
  BookOpen,
  Bot as BotIcon,
  Boxes,
  Brain,
  ChartColumn,
  CircleCheck,
  CirclePause,
  Cloud,
  CodeXml,
  Ellipsis,
  FileText,
  Fingerprint,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Pencil,
  Plus,
  QrCode,
  Server,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react-native'
import {
  crew,
  person,
  servers,
  useBotPage,
  useComputers,
  useMembers,
  useMarket,
  useMemory,
  useUsage,
  useFiles,
  useLogins,
  useSecurity,
} from '../fixtures'
import { ProviderIcon } from '../../src/kit/provider-icon'
import { Action, Avatar, Find, Group, Header, Icon, Layer, Row, Swipe, Tabs, useDemo } from './ui'

export function Picker() {
  const { id, data, edit, open, journey, close } = useDemo()
  const choose = (key, name) => {
    edit({
      [key]: name,
      ...(key === 'runtime' ? { model: name === 'OpenCode' ? 'Default' : 'GPT' } : {}),
    })
    if (journey === 'bot' && key === 'runtime') open('bot')
    else if (journey === 'develop') open(key === 'runtime' ? 'model' : 'task')
    else close()
  }
  if (id === 'servers')
    return (
      <Layer title="Ganti server">
        {servers.list().map((s) => (
          <Row
            key={s.id}
            selected={s.name === data.server}
            title={s.name}
            note={s.origin}
            icon={Server}
            onClick={() => choose('server', s.name)}
          />
        ))}
        <Row icon={Plus} title="Tambahkan server" to="scan" />
        <Row icon={LogOut} title="Keluar dari server" tone="red" to="sign-out" />
      </Layer>
    )
  if (id === 'model')
    return (
      <Layer title="Pilih model">
        <small>{data.runtime} · MacBook Pro</small>
        {(data.runtime === 'OpenCode'
          ? ['Default', 'Model project']
          : ['GPT', 'GPT mini', 'Default']
        ).map((model) => (
          <Row
            key={model}
            lead={<ProviderIcon of={data.runtime === 'OpenCode' ? 'opencode' : 'codex'} />}
            title={model}
            selected={data.model === model}
            onClick={() => choose('model', model)}
          />
        ))}
      </Layer>
    )
  return (
    <Layer title="Pilih runtime">
      <Group
        title={
          <span className="line">
            <Laptop size={17} /> MacBook Pro <span className="green">· Online</span>
          </span>
        }
      >
        {['Codex', 'Claude Code', 'OpenCode'].map((name, i) => (
          <Row
            key={name}
            lead={<ProviderIcon size={25} of={['codex', 'claude-code', 'opencode'][i]} />}
            title={name}
            note={['ChatGPT · Akun pribadi', 'Perlu login', 'Akun workspace'][i]}
            selected={i === 1 ? undefined : data.runtime === name}
            onClick={() => (i === 1 ? open('signin') : choose('runtime', name))}
          />
        ))}
      </Group>
      <Group
        title={
          <span className="line">
            <Cloud size={17} /> Studio Cloud
          </span>
        }
      >
        <Row
          icon={CirclePause}
          title="Komputer tertidur"
          note="Aktifkan untuk melihat runtime"
          to="computers"
        />
      </Group>
      <Action kind="soft" to="computers">
        <Plus size={19} />
        Hubungkan runtime
      </Action>
    </Layer>
  )
}
export function Bot() {
  const { data, edit, page, open, journey } = useDemo()
  const { bot } = useBotPage()
  const create = page === 'new-bot'
  return (
    <>
      <Header title={create ? 'Buat Bot' : 'Profil Bot'} to={create ? 'chats' : 'home'}>
        {!create && <Icon icon={Ellipsis} label="Opsi Bot" to="more" />}
      </Header>
      <div className="scroll">
        <div className="center profile">
          <Avatar size={92} />
          {!create && (
            <>
              <h2>{data.bot}</h2>
              <small>Bot utama · {data.server}</small>
            </>
          )}
        </div>
        {create && (
          <label>
            Nama Bot
            <input
              className="field"
              value={data.newName ?? data.bot}
              onChange={(e) => edit({ newName: e.target.value })}
            />
          </label>
        )}
        <Group title="Lingkungan kerja">
          <Row icon={Laptop} title="MacBook Pro" note="Online" to="computers" />
          <Row
            lead={<ProviderIcon of={data.runtime === 'Codex' ? 'codex' : 'opencode'} />}
            title="Runtime"
            note={data.runtime}
            to="runtime"
          />
          <Row icon={Boxes} title="Model" note={data.model} to="model" />
        </Group>
        {!create && (
          <>
            <Row
              icon={BookOpen}
              title="Instruksi Bot"
              note={data.instructions ?? bot.instructions}
              to="instructions"
            />
            <Row icon={CircleCheck} title="Goal dan Routine" note="2 Goal · 1 Routine" to="goals" />
          </>
        )}
      </div>
      <div className="foot">
        <Action
          disabled={create && data.newName?.trim() === ''}
          onClick={() =>
            open(
              create ? (journey === 'bot' ? 'runtime' : 'bot') : 'mochi',
              create ? { bot: data.newName ?? data.bot } : undefined,
            )
          }
        >
          {create ? 'Buat Bot' : 'Buka chat'}
        </Action>
      </div>
    </>
  )
}

const accountPages = {
  computers: ['Komputer', Monitor],
  market: ['Marketplace', Boxes],
  skills: ['Skill', BookOpen],
  files: ['File', FileText],
  logins: ['Login & browser', KeyRound],
  memory: ['Memori', Brain],
  usage: ['Pemakaian', ChartColumn],
  members: ['Anggota', Users],
  notifications: ['Notifikasi', Bell],
  security: ['Keamanan', ShieldCheck],
  audit: ['Audit', ShieldCheck],
}
function Profile() {
  const { data, open } = useDemo()
  const link = (id) => (
    <Row key={id} icon={accountPages[id][1]} title={accountPages[id][0]} to={id} />
  )
  return (
    <>
      <div className="speaker">
        <div className="initials">NW</div>
        <div>
          <h2>{person.name}</h2>
          <small>{person.email}</small>
        </div>
      </div>
      <Row icon={Server} title={data.server} note="Administrator · Ganti server" to="servers" />
      <Group title="Workspace">{['computers', 'members', 'market', 'files'].map(link)}</Group>
      <Group title="Preferensi">
        {['notifications', 'memory', 'logins', 'security', 'usage'].map(link)}
      </Group>
      <Row icon={LogOut} title="Keluar dari server" tone="red" to="sign-out" />
      <Row icon={Trash2} title="Hapus akun" tone="red" onClick={() => open('remove')} />
    </>
  )
}
function Toggle({ name, initial = true }) {
  const { data, edit } = useDemo()
  const value = data.toggles?.[name] ?? initial
  return (
    <Row
      title={name}
      role="switch"
      aria-checked={value}
      end={<span className="toggle" />}
      onClick={() => edit({ toggles: { ...data.toggles, [name]: !value } })}
    />
  )
}
function Computers() {
  const { rows } = useComputers()
  const { data, edit, open } = useDemo()
  return (
    <>
      <Group title="Tersedia untuk Bot">
        {rows.map((d) => (
          <Row
            key={d.id}
            icon={d.kind === 'cloud' ? Cloud : Laptop}
            title={d.name}
            note={
              d.awake || data.wake
                ? 'Online · ' + d.tasks + ' tugas'
                : 'Tertidur · Ketuk untuk menyalakan'
            }
            onClick={() => (d.awake || data.wake ? open('remote') : edit({ wake: true }))}
          />
        ))}
      </Group>
      <Group title="MacBook Pro">
        <Row icon={HardDrive} title="CPU 29% · Memori 56%" note="Terhubung ke Studio Kecil" />
        <Row icon={CodeXml} title="Runtime" note={data.runtime} to="runtime" />
      </Group>
      <Action kind="soft" to="scan">
        <Plus size={18} />
        Hubungkan komputer
      </Action>
    </>
  )
}
function Members() {
  const { data, open, finish, page } = useDemo()
  const { rows, pending } = useMembers()
  return (
    <>
      <Group title="Studio Kecil">
        {rows
          .filter((r) => !data.hidden.includes(r.id))
          .map((r) => (
            <Row
              key={r.id}
              icon={Users}
              title={r.name}
              note={r.isYou ? 'Administrator · Kamu' : 'Editor'}
              onClick={r.isYou ? undefined : () => open('member-remove')}
              end={r.isYou ? false : <Ellipsis size={17} />}
            />
          ))}
      </Group>
      <Group title="Undangan tertunda">
        {[...pending, ...(data.invited ?? [])]
          .filter((r) => !data.hidden.includes(r.id))
          .map((r) => (
            <Swipe
              key={r.id}
              title="Opsi undangan"
              shown={page === 'cancel-invite'}
              action="Batalkan"
              onAction={() =>
                finish('members', 'Undangan dibatalkan', { hidden: [...data.hidden, r.id] })
              }
            >
              <Row icon={Mail} title={r.email} note={r.role === 'EDITOR' ? 'Editor' : 'Pembaca'} />
            </Swipe>
          ))}
      </Group>
      <Action to="invite">
        <Plus size={18} />
        Undang orang
      </Action>
    </>
  )
}
function Market() {
  const { page, data, open, edit } = useDemo()
  const [q, set] = useState('')
  const { apps, skills } = useMarket(q)
  return (
    <>
      <Tabs
        options={[
          ['market', 'Aplikasi'],
          ['skills', 'Skill'],
        ]}
        active={page}
      />
      {page === 'market' ? (
        <>
          <Find value={q} onChange={set} placeholder="Cari aplikasi" />
          {apps.rows.map((row) => (
            <Row
              key={row.id}
              icon={Boxes}
              title={row.name}
              note={
                row.name === 'Google Drive' || data.connected?.[row.id]
                  ? 'Terhubung'
                  : 'Hubungkan akun'
              }
              onClick={() => edit({ connected: { ...data.connected, [row.id]: true } })}
            />
          ))}
          {!apps.rows.length && <p className="quiet">Tidak ada aplikasi yang cocok.</p>}
        </>
      ) : (
        skills.rows
          .filter((s) => !data.hidden.includes(s.id))
          .map((s) => (
            <Row
              key={s.id}
              icon={BookOpen}
              title={s.name}
              note={s.description}
              end={<Ellipsis />}
              onClick={() => open('skill-remove')}
            />
          ))
      )}
      {page === 'skills' && data.hidden.includes('research') && <p>Belum ada skill terpasang.</p>}
    </>
  )
}
function Memory() {
  const { page, data, edit, finish } = useDemo()
  const scope = data.scope ?? 'personal'
  const { rows } = useMemory(scope)
  return (
    <>
      <div className="tabs">
        {['personal', 'team'].map((id) => (
          <button key={id} aria-pressed={scope === id} onClick={() => edit({ scope: id })}>
            {id === 'personal' ? 'Pribadi' : 'Tim'}
          </button>
        ))}
      </div>
      {data.hidden.includes(scope) ? (
        <Action
          kind="soft"
          onClick={() => edit({ hidden: data.hidden.filter((s) => s !== scope) })}
        >
          Pulihkan memori
        </Action>
      ) : (
        rows.map((r) => (
          <Swipe
            key={r.id}
            action="Lupakan"
            shown={page === 'memory-swipe'}
            title="Opsi memori"
            onAction={() =>
              finish('memory', 'Memori dilupakan', { hidden: [...data.hidden, scope] })
            }
          >
            <Row icon={Brain} title={r.title} note={r.text} />
          </Swipe>
        ))
      )}
    </>
  )
}
function Usage() {
  const { week, meters } = useUsage()
  return (
    <>
      <Group title="7 hari terakhir">
        <h1>{week.reduce((sum, x) => sum + x.tokens, 0).toLocaleString('id-ID')} token</h1>
        <div className="usage">
          {week.map((w) => (
            <div key={w.at}>
              <i style={{ height: w.tokens / 250 }} />
              {w.tokens / 1000}k
            </div>
          ))}
        </div>
      </Group>
      {meters.map((m) => (
        <Group title={m.name} key={m.id}>
          <progress aria-label={m.name} value={m.share} max={1} />
          <small>37% terpakai · Reset dalam 3 jam</small>
        </Group>
      ))}
    </>
  )
}
function Security() {
  const { rows } = useSecurity()
  const { data, open } = useDemo()
  return (
    <>
      <Group title="Akses">
        <Toggle name="Kunci aplikasi" />
        <Toggle name="Gunakan biometrik" />
      </Group>
      <Group title="Perangkat">
        {rows
          .filter((r) => !data.hidden.includes(r.id))
          .map((r) => (
            <Row
              key={r.id}
              title={r.client}
              note={r.current ? 'Perangkat ini' : 'Makassar · 20 menit lalu'}
              icon={r.current ? Smartphone : Laptop}
              onClick={r.current ? undefined : () => open('device-out')}
            />
          ))}
      </Group>
    </>
  )
}
function Files() {
  const { rows } = useFiles()
  const { open } = useDemo()
  return (
    <Group title="Terbaru">
      {rows.map((r) => (
        <Row
          key={r.id}
          icon={FileText}
          title={r.name}
          note={Math.round(r.size / 1024) + ' KB'}
          onClick={() => open('document', { file: r.name })}
        />
      ))}
    </Group>
  )
}
function Logins() {
  const { rows } = useLogins()
  const { page, edit, data } = useDemo()
  return (
    <>
      {page === 'protected' && !data.unlocked ? (
        <div className="center profile">
          <Lock size={38} />
          <h2>Login terkunci</h2>
          <p className="readable">Verifikasi identitasmu untuk melihat akun tersimpan.</p>
          <Action onClick={() => edit({ unlocked: true })}>Buka dengan biometrik</Action>
        </div>
      ) : (
        <Group title="MacBook Pro">
          {rows.map((r) => (
            <Row key={r.id} icon={Globe} title={r.site} note={r.account} to="signin" />
          ))}
        </Group>
      )}
      <p className="readable">Bot tetap meminta izin setiap kali menggunakan akun tersimpan.</p>
    </>
  )
}
function Notifications() {
  return (
    <Group title="Kirim notifikasi saat">
      <Toggle name="Bot membutuhkan jawaban" />
      <Toggle name="Tugas selesai" />
      <Toggle name="Ada pesan di grup" />
      <Toggle name="Routine dijalankan" initial={false} />
    </Group>
  )
}
function Audit() {
  return (
    <div className="center profile">
      <Monitor size={40} />
      <h2>Audit tersedia di web</h2>
      <p className="readable">
        Untuk meninjau aktivitas organisasi, buka Pengaturan lalu pilih Audit dari komputer.
      </p>
      <Action kind="soft" to="account">
        Kembali ke pengaturan
      </Action>
    </div>
  )
}
const sections = {
  account: Profile,
  computers: Computers,
  members: Members,
  market: Market,
  skills: Market,
  memory: Memory,
  usage: Usage,
  security: Security,
  files: Files,
  logins: Logins,
  notifications: Notifications,
  audit: Audit,
}
export function Account() {
  const { page } = useDemo()
  const id =
    { 'cancel-invite': 'members', 'memory-swipe': 'memory', protected: 'logins' }[page] ?? page
  const Section = sections[id]
  return (
    <>
      <Header
        title={accountPages[id]?.[0] ?? 'Pengaturan'}
        to={id === 'account' ? 'home' : 'account'}
      />
      <div className="scroll">
        <Section />
      </div>
    </>
  )
}

const confirms = {
  'member-remove': [
    'Keluarkan Ayu?',
    'Ayu tidak akan bisa membuka workspace ini lagi.',
    'Keluarkan',
    'members',
    'ayu',
  ],
  'device-out': [
    'Keluarkan MacBook Pro?',
    'Sesi pada perangkat tersebut akan berakhir.',
    'Keluarkan perangkat',
    'security',
    'mac',
  ],
  'skill-remove': [
    'Hapus Riset pasar?',
    'Bot tidak bisa lagi memakai skill ini.',
    'Hapus skill',
    'skills',
    'research',
  ],
  archive: [
    'Arsipkan Bot?',
    'Riwayat percakapan Mochi tetap tersimpan.',
    'Arsipkan Bot',
    'chats',
    'mochi',
  ],
  'sign-out': [
    'Keluar dari server?',
    'Kamu perlu masuk kembali untuk membuka Studio Kecil.',
    'Keluar',
    'signed-out',
  ],
}
export function AccountLayer() {
  const { id, open, close, finish, data } = useDemo()
  const { bot } = useBotPage()
  const [value, set] = useState(
    id === 'rename'
      ? data.bot
      : id === 'instructions'
        ? (data.instructions ?? bot.instructions)
        : '',
  )
  const [role, change] = useState('VIEWER')
  if (confirms[id]) {
    const [title, description, label, to, hidden] = confirms[id]
    return (
      <Layer title={title} kind="modal">
        <div className="stack">
          <p>{description}</p>
          <Action
            kind="danger"
            onClick={() =>
              finish(
                to,
                'Perubahan diterapkan di pratinjau',
                hidden ? { hidden: [...data.hidden, hidden] } : {},
              )
            }
          >
            {label}
          </Action>
          <Action kind="soft" onClick={close}>
            Batal
          </Action>
        </div>
      </Layer>
    )
  }
  if (id === 'invite')
    return (
      <Layer title="Undang orang">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            finish('members', 'Undangan ditambahkan', {
              invited: [...(data.invited ?? []), { id: value, email: value, role }],
            })
          }}
        >
          <label>
            Alamat email
            <input
              type="email"
              required
              value={value}
              onChange={(e) => set(e.target.value)}
              className="field"
              placeholder="nama@example.test"
            />
          </label>
          <label>
            Peran
            <select className="field" value={role} onChange={(e) => change(e.target.value)}>
              <option value="VIEWER">Pembaca</option>
              <option value="EDITOR">Editor</option>
            </select>
          </label>
          <button className="cta" disabled={!value.trim()}>
            Kirim undangan
          </button>
        </form>
      </Layer>
    )
  if (id === 'more')
    return (
      <Layer title={data.bot}>
        <Row icon={Pencil} title="Ganti nama" to="rename" />
        <Row icon={BookOpen} title="Instruksi" to="instructions" />
        <Row icon={Archive} title="Arsipkan Bot" tone="red" to="archive" />
      </Layer>
    )
  if (id === 'instructions' || id === 'rename')
    return (
      <Layer title={id === 'rename' ? 'Ganti nama' : 'Instruksi Bot'}>
        <div className="stack">
          <textarea
            aria-label={id === 'rename' ? 'Nama' : 'Instruksi'}
            className="field"
            rows={id === 'rename' ? 1 : 5}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <Action
            disabled={!value.trim()}
            onClick={() =>
              finish(id === 'rename' ? 'bot' : 'mochi', 'Perubahan disimpan', {
                [id === 'rename' ? 'bot' : 'instructions']: value,
              })
            }
          >
            Simpan
          </Action>
        </div>
      </Layer>
    )
  if (id === 'remove')
    return (
      <Layer title="Hapus akun">
        <div className="stack">
          <p>
            Akses dan data akun akan dihapus. Masukkan alamat email untuk meminta kode verifikasi.
          </p>
          <input
            type="email"
            className="field"
            value={value}
            aria-label="Konfirmasi email"
            placeholder={person.email}
            onChange={(e) => set(e.target.value)}
          />
          <Action
            disabled={value !== person.email}
            kind="danger"
            onClick={() => finish('account', 'Simulasi permintaan kode selesai')}
          >
            Minta kode verifikasi
          </Action>
        </div>
      </Layer>
    )
  return (
    <Layer title="Pilih tindakan">
      <Row icon={FileText} title="Pilih file" to="files" />
      <Row icon={BotIcon} title="Pilih Bot" to="chats" />
      <Row icon={Settings2} title="Pengaturan" to="account" />
    </Layer>
  )
}

const steps = {
  scan: [
    'Hubungkan Ngertiin',
    'Pindai kode QR di aplikasi desktop.',
    'Masukkan alamat server',
    'address',
  ],
  address: [
    'Alamat server',
    'Gunakan alamat yang diberikan timmu.',
    'Lanjutkan',
    'email',
    'Alamat server',
    'url',
    'https://studio.example.test',
  ],
  email: [
    'Masuk ke Studio Kecil',
    'Masukkan email yang terdaftar di server ini.',
    'Kirim kode',
    'code-entry',
    'Email',
    'email',
    person.email,
  ],
  password: [
    'Kata sandi',
    'Masuk ke Studio Kecil sebagai ' + person.email + '.',
    'Masuk',
    'second',
    'Kata sandi contoh',
    'password',
    'contoh',
  ],
  'code-entry': [
    'Periksa email',
    'Masukkan 6 digit kode yang dikirim ke ' + person.email + '.',
    'Verifikasi',
    'ready',
    'Kode verifikasi',
    'text',
    '164225',
  ],
  second: [
    'Verifikasi dua langkah',
    'Gunakan kode dari aplikasi autentikator.',
    'Verifikasi',
    'ready',
    'Kode autentikasi',
    'text',
    '032488',
  ],
  confirm: ['Gunakan akun ini?', 'Nara Wijaya · Studio Kecil', 'Ya, lanjutkan', 'ready'],
  ready: [
    'Selamat datang, Nara',
    '3 Bot dan 2 komputer siap di Studio Kecil.',
    'Buka chat',
    'home',
  ],
  locked: ['Ngertiin terkunci', 'Gunakan biometrik untuk melanjutkan.', 'Buka aplikasi', 'home'],
  'signed-out': [
    'Sesi berakhir',
    'Masuk lagi untuk melanjutkan percakapan.',
    'Masuk lagi',
    'email',
  ],
  update: [
    'Pembaruan diperlukan',
    'Perbarui Ngertiin agar bisa terhubung ke server ini.',
    'Perbarui aplikasi',
    'ready',
  ],
}
export function Connect() {
  const { page, open } = useDemo()
  const [title, note, cta, next, label, type, original] = steps[page]
  const [value, set] = useState(original ?? '')
  const code = ['code-entry', 'second'].includes(page)
  const valid =
    !label ||
    (code
      ? /^\d{6}$/.test(value)
      : type === 'url'
        ? /^https:\/\/[^\s.]+\.[^\s]+/.test(value)
        : type === 'email'
          ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)
          : value.length > 0)
  const Hero = {
    scan: QrCode,
    locked: Fingerprint,
    confirm: ShieldCheck,
    'signed-out': Lock,
    update: Smartphone,
  }[page]
  return (
    <>
      <Header
        title="Ngertiin"
        to={
          page === 'scan'
            ? 'servers'
            : page === 'address'
              ? 'scan'
              : page === 'email'
                ? 'address'
                : 'email'
        }
      />
      <div className="scroll stack connect">
        {Hero ? (
          <div className="hero-icon">
            <Hero size={42} />
          </div>
        ) : (
          <Avatar size={64} />
        )}
        <h1>{title}</h1>
        <p className="readable">{note}</p>
        {page === 'scan' && (
          <button className="qr" aria-label="Simulasikan pindai QR" onClick={() => open('confirm')}>
            <QrCode size={124} strokeWidth={1.15} />
            <small>Ketuk untuk simulasi</small>
          </button>
        )}
        {label && (
          <label>
            {label}
            <input
              className={'field ' + (code ? 'digits' : '')}
              value={value}
              type={type}
              inputMode={code ? 'numeric' : undefined}
              maxLength={code ? 6 : undefined}
              autoComplete="off"
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        {label && !valid && value && (
          <small className="red">{code ? 'Gunakan enam angka.' : 'Periksa kembali isianmu.'}</small>
        )}
        {page === 'ready' && (
          <div className="people">
            {crew.map((b) => (
              <button key={b.id} onClick={() => open(b.id === 'kiko' ? 'task' : b.id)}>
                <Avatar id={b.id} size={56} />
                {b.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="foot stack">
        <Action disabled={!valid} to={next}>
          {cta}
          <ArrowRight size={18} />
        </Action>
        {page === 'email' && (
          <Action kind="soft" to="password">
            Gunakan kata sandi
          </Action>
        )}
        {code && (
          <Action kind="soft" to="email">
            Kirim ulang kode
          </Action>
        )}
        {page === 'confirm' && (
          <Action kind="soft" to="scan">
            Gunakan akun lain
          </Action>
        )}
      </div>
    </>
  )
}
export function Kit() {
  return (
    <>
      <Header title="Komponen" />
      <div className="scroll">
        <h1>Ngertiin</h1>
        <p>Tipografi untuk percakapan dan keputusan.</p>
        <Group title="Identitas">
          <div className="line">
            {crew.map((b) => (
              <Avatar key={b.id} id={b.id} size={48} />
            ))}
            <Avatar id="team" size={48} />
          </div>
        </Group>
        <Group title="Status">
          <div className="spread">
            <span className="green">Selesai</span>
            <span className="amber">Perlu izin</span>
            <span className="red">Gagal</span>
          </div>
        </Group>
        <Group title="Tindakan">
          <div className="stack">
            <Action to="kit-sheet">Buka sheet</Action>
            <Action kind="soft" to="drawer">
              Buka drawer
            </Action>
          </div>
        </Group>
        <Toggle name="Notifikasi" />
        <Row icon={Laptop} title="MacBook Pro" note="Online" to="computers" />
        <Row icon={BotIcon} title="Pilih runtime" to="runtime" />
      </div>
    </>
  )
}
