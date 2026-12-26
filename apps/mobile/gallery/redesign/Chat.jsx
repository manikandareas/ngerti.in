import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  AudioLines,
  Bot,
  Server,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock3,
  Copy,
  FileText,
  GitBranch,
  Image,
  Laptop,
  Lock,
  Menu,
  MessageCircle,
  Mic,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  Users,
  WifiOff,
  X,
} from 'lucide-react-native'
import {
  bots,
  crew,
  group,
  decision,
  person,
  posts,
  task,
  useChat,
  useDecisions,
  words,
} from '../fixtures'
import { send } from '../rn'
import { stillFace } from '../pixels'
import {
  Action,
  Avatar,
  ChatIdentity,
  Find,
  Group,
  Header,
  Icon,
  Layer,
  Row,
  Swipe,
  useDemo,
} from './ui'

const botLinks = { mochi: 'mochi', aria: 'aria', kiko: 'task' }
const draft = posts.at(-1).parts[0].text

export function Drawer() {
  const { data, open } = useDemo()
  return (
    <Layer title="Ngertiin" kind="drawer">
      <Row
        icon={Server}
        title={data.server}
        note="Ganti server"
        to="servers"
        end={<ChevronDown size={17} />}
      />
      <Row
        title="Semua percakapan"
        icon={MessageCircle}
        to="chats"
        tone="selected"
        end={<Search size={19} />}
      />
      <Group title="Bot" action={<Icon plain icon={Plus} label="Buat Bot" to="new-bot" />}>
        {crew
          .filter((bot) => !data.hidden.includes(bot.id))
          .map((b) => (
            <Row
              key={b.id}
              lead={<Avatar id={b.id} size={31} />}
              title={b.id === 'mochi' ? data.bot : b.name}
              to={botLinks[b.id]}
              end={b.id === 'mochi' ? <small className="link">1 menunggu</small> : false}
            />
          ))}
      </Group>
      <Group title="Grup" action={<Icon plain icon={Plus} label="Buat grup" to="new-group" />}>
        <Row icon={Users} title={data.group ?? group.title} to="team" end={false} />
      </Group>
      <Row icon={Laptop} title="Komputer" to="computers" />
      <Row icon={Settings2} title="Pengaturan" onClick={() => open('account')} />
    </Layer>
  )
}

export function Welcome() {
  const { data } = useDemo()
  return (
    <>
      <Header root title={data.server} />
      <div className="scroll center">
        <Avatar size={92} />
        <h2>Hai Nara, aku {data.bot}.</h2>
        <p className="readable">
          Ceritakan apa yang ingin kamu kerjakan. Kita bisa mulai dari satu tugas kecil.
        </p>
        <div className="tile">
          <Row icon={Send} title="Beri tugas pertama" to="compose" />
          <Row icon={Laptop} title="Hubungkan komputer" to="computers" />
          <Row icon={Settings2} title="Atur cara kerjaku" to="instructions" />
        </div>
      </div>
      <Composer thread="mochi" />
    </>
  )
}

export function Chats() {
  const { data, open, page, finish } = useDemo()
  const [q, set] = useState('')
  const rows = [...bots, group].filter(
    (b) =>
      !data.hidden.includes(b.sessionId) &&
      [b.title, b.lastMessage.text].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <>
      <Header title={page === 'search' ? 'Pencarian' : 'Percakapan'} root={page !== 'search'}>
        <Icon icon={Plus} label="Percakapan baru" to="new-chat" />
      </Header>
      <div className="scroll">
        <Find
          value={q}
          onChange={set}
          focus={page === 'search'}
          placeholder="Cari Bot, grup, atau pesan"
        />
        {page === 'loading' ? (
          <div aria-label="Memuat chat" className="skeleton">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} />
            ))}
          </div>
        ) : page === 'error' ? (
          <div className="center rd-group">
            <h2>Chat belum bisa dimuat</h2>
            <p className="readable">Periksa koneksi lalu coba lagi.</p>
            <Action to="chats">Coba lagi</Action>
          </div>
        ) : (
          <Group title={q ? 'Hasil pencarian' : 'Terbaru'}>
            {rows.map((b, i) => {
              const id = b.sessionId
              const row = (
                <Row
                  lead={<Avatar id={id} size={46} />}
                  title={id === 'mochi' ? data.bot : b.title}
                  note={b.lastMessage.text}
                  end={<small>{(i + 1) * 3} m</small>}
                  onClick={() => open(botLinks[id] ?? id)}
                />
              )
              return id === 'mochi' ? (
                <div key={id}>{row}</div>
              ) : (
                <Swipe
                  key={id}
                  shown={id === 'aria' && page === 'chat-swipe'}
                  title={'Opsi ' + b.title}
                  action="Arsipkan"
                  onAction={() =>
                    finish('chats', 'Percakapan diarsipkan', { hidden: [...data.hidden, id] })
                  }
                >
                  {row}
                </Swipe>
              )
            })}
            {!rows.length && <p className="readable">Tidak ada percakapan yang cocok.</p>}
          </Group>
        )}
      </div>
    </>
  )
}

export function Composer({ thread, code = false }) {
  const { data, edit, open, page, scroll } = useDemo()
  const text = data.drafts[thread] ?? ''
  const reply = page === 'reply' && !data.noReply
  const file = page === 'attached' && !data.noFile
  const set = (text) => edit({ drafts: { ...data.drafts, [thread]: text } })
  function submit(e) {
    e.preventDefault()
    if (!text.trim() && !file) return
    const message = { text: text.trim(), file, reply }
    edit({
      drafts: { ...data.drafts, [thread]: '' },
      messages: { ...data.messages, [thread]: [...(data.messages[thread] ?? []), message] },
      noReply: true,
      noFile: true,
    })
    requestAnimationFrame(() =>
      scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' }),
    )
  }
  return (
    <form className={'composer ' + (code ? 'code-input' : '')} onSubmit={submit}>
      {reply && (
        <div className="quote">
          <small>Mochi · {draft}</small>
          <Icon icon={X} plain label="Batalkan balasan" onClick={() => edit({ noReply: true })} />
        </div>
      )}
      {file && (
        <div className="quote">
          <FileText size={18} />
          Laporan mingguan.pdf
          <Icon icon={X} plain label="Lepas lampiran" onClick={() => edit({ noFile: true })} />
        </div>
      )}
      <div className="line">
        <Icon
          icon={Plus}
          label="Tambahkan"
          plain
          onClick={() => open(thread === 'team' ? 'team-add' : 'add', { attachmentFor: thread })}
        />
        <input
          aria-label="Kirim pesan"
          placeholder={code ? 'Tanya Kiko…' : 'Kirim pesan…'}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
        {code && (
          <Icon label="Pilih runtime" plain to="runtime">
            <span className="link">⌘</span>
            <ChevronDown size={14} />
          </Icon>
        )}
        <Icon icon={Mic} plain label="Dikte" to="voice" />
        <button
          aria-label={text || file ? 'Kirim' : 'Bicara'}
          className="send"
          type={text || file ? 'submit' : 'button'}
          onClick={text || file ? undefined : () => open('voice')}
        >
          {text || file ? <ArrowUp /> : <AudioLines />}
        </button>
      </div>
    </form>
  )
}

export function Outgoing({ thread }) {
  const { data } = useDemo()
  return data.messages[thread]?.map((item, i) => (
    <div className="mine" key={i}>
      {item.reply && <small>{draft}</small>}
      {item.file && <small>Laporan mingguan.pdf</small>}
      {item.text}
    </div>
  ))
}
function reportContext(returnChat) {
  return {
    returnChat,
    task: task.title,
    taskState: 'Review',
    currentProject: 'Studio Web',
    currentComputer: 'MacBook Pro',
  }
}

function Delegation() {
  const { open, data, page, journey } = useDemo()
  return (
    <div className="event">
      <button
        onClick={() =>
          open(
            page === 'home' && journey === 'delegate' ? 'delegation' : 'task',
            reportContext(page),
          )
        }
      >
        <GitBranch size={15} />
        <Avatar size={20} />
        {data.bot}
        <span>ke</span>
        <Avatar id="kiko" size={20} />
        Kiko <span className="green">{data.shipped ? 'Selesai' : 'Siap ditinjau'}</span>
        <ChevronRight size={14} />
      </button>
    </div>
  )
}
function Brief() {
  const { open, data } = useDemo()
  return (
    <>
      <div className="time">Hari ini, 09.41</div>
      <div className="morning">
        <h1>Pagi, Nara.</h1>
        <p>
          Draf pengumuman Studio sudah siap. Aku juga minta Kiko memperbarui tampilan laporan
          mingguan.
        </p>
      </div>
      <Delegation />
      <button className="report" onClick={() => open('review', reportContext('home'))}>
        <span className="chart-art">
          <span>Studio</span>
          <b>Laporan mingguan</b>
          <span className="bars">
            {[17, 24, 19, 31, 25, 36, 42].map((n, i) => (
              <i key={i} style={{ height: n }} />
            ))}
          </span>
        </span>
        <span className="grow">
          Tampilan laporan
          <small>
            1 file berubah · <span className="green">+2</span> <span className="red">−1</span>
          </small>
        </span>
        <ChevronRight size={18} />
      </button>
      {data.answered ? (
        <Row
          icon={CircleCheck}
          title="Waktu pengiriman dipilih"
          note={data.answered}
          onClick={() => send({ screen: 'result', option: data.answerIndex })}
        />
      ) : (
        <div className="question">
          <div className="line">
            <CircleHelp size={17} className="amber" />
            <small className="amber">Perlu keputusanmu</small>
          </div>
          <strong>{decision.title}</strong>
          <div className="line">
            <button onClick={() => open('decision')}>
              Pilih waktu <ChevronRight size={16} />
            </button>
            <button onClick={() => open('document', { file: null })}>Baca draf</button>
          </div>
        </div>
      )}
    </>
  )
}
function Events() {
  const { open } = useDemo()
  return (
    <>
      <div className="time">Hari ini, 09.12</div>
      <div className="mine">Cek angka minggu ini dan siapkan laporan.</div>
      <div className="time">
        <Users size={15} /> Nara menambahkan Aria ke grup
      </div>
      <div className="line">
        <Avatar id="aria" size={24} />
        <strong>Aria</strong>
      </div>
      <p>Aku cek datanya dulu. Untuk tampilan laporan, Kiko bisa bantu.</p>
      <Delegation />
      <div className="time">
        <Laptop size={15} /> Runtime pindah ke MacBook Pro
      </div>
      <details className="activity">
        <summary>3 langkah selesai</summary>
        <p>Membaca dua file</p>
        <p>Memeriksa angka penjualan</p>
        <p>Menyimpan ringkasan</p>
      </details>
      <Row
        icon={FileText}
        title="Laporan mingguan.pdf"
        note="183 KB · Lihat dokumen"
        onClick={() => open('document', { file: 'Laporan mingguan.pdf' })}
      />
      <Row
        icon={CircleCheck}
        title="200 pelanggan aktif"
        note="Goal diperbarui · 128 dari 200"
        to="goals"
      />
      <Row
        icon={Clock3}
        title="Rekap penjualan harian"
        note="Routine · Besok, 09.00"
        to="routines"
      />
      <Row icon={ShieldCheck} title="Izin diperlukan" note="Periksa perubahan" to="permission" />
    </>
  )
}

function chatPill(page, data) {
  if (page === 'aria' || page === 'queue') {
    if (data.stopped) return { to: 'run', status: 'Dihentikan', tone: 'quiet' }
    const queued = (page === 'queue' || data.queued) && !data.unqueued
    return {
      to: 'run',
      status: queued ? 'merangkum · 1 antrean' : 'sedang merangkum',
      tone: 'pulse',
    }
  }
  if (page === 'offline') return { to: 'servers', status: 'Luring', tone: 'amber' }
  if (page === 'events') return { to: 'group-status', status: 'Perlu izin', tone: 'amber' }
  if (page === 'delegation')
    return { to: 'group-status', status: data.shipped ? 'Selesai' : 'Siap ditinjau', tone: 'green' }
  if (page === 'team') return { to: 'group-status' }
  if ((page === 'mochi' || page === 'home') && !data.answered)
    return { to: 'bot-status', status: 'Perlu jawaban', tone: 'amber' }
  return { to: 'bot' }
}

export function Chat() {
  const { data, edit, page, open, scroll } = useDemo()
  const team = ['team', 'delegation', 'events'].includes(page)
  const busy = ['aria', 'queue'].includes(page)
  const thread = team ? 'team' : busy ? 'aria' : 'mochi'
  const { chat, posts: history, runs } = useChat(thread)
  const title = team ? (data.group ?? chat.title) : busy ? 'Aria' : data.bot
  const home = page === 'home' || page === 'offline'
  const hold = useRef()
  const stopped = data.stopped && busy
  const historyRows =
    (page === 'mochi' || page === 'result') && data.request
      ? [{ mine: true, parts: [{ text: data.request }] }, ...history.slice(3)]
      : history
  return (
    <>
      <div className={home ? 'top chat-top hero' : 'top chat-top'}>
        <Icon icon={Menu} label="Buka menu" to="drawer">
          <i className="dot" />
        </Icon>
        <ChatIdentity avatar={thread} name={title} large={home} {...chatPill(page, data)} />
        <div className="tools">
          {home ? (
            <Icon label="Profil dan pengaturan" to="account">
              NW
            </Icon>
          ) : (
            <div className="glass">
              <Icon plain label="Cari" icon={Search} to="search" />
              {busy && !stopped ? (
                <Icon
                  plain
                  label="Hentikan pekerjaan ini"
                  icon={Square}
                  onClick={() => edit({ stopped: true })}
                />
              ) : (
                <Icon plain label="Aktivitas" icon={AudioLines} to={busy ? 'run' : 'events'} />
              )}
            </div>
          )}
        </div>
      </div>
      <div className="scroll conversation" ref={scroll}>
        {page === 'offline' && (
          <div className="time amber">
            <WifiOff size={16} /> Luring · Menampilkan percakapan terakhir
          </div>
        )}
        {home ? (
          <Brief />
        ) : page === 'events' ? (
          <Events />
        ) : (
          <>
            <div className="time">Hari ini, 09.30</div>
            {historyRows.map((post, i) =>
              post.parts[0].type === 'file' ? (
                <button className="image-preview" key={post.id} onClick={() => open('viewer')}>
                  <img src={stillFace('mochi', 220)} alt="Mochi.png" />
                </button>
              ) : (
                <div
                  key={i}
                  className={post.mine ? 'mine' : 'response'}
                  onPointerDown={() => {
                    hold.current = setTimeout(() => open('hold', { held: post.parts[0].text }), 550)
                  }}
                  onPointerUp={() => clearTimeout(hold.current)}
                  onPointerCancel={() => clearTimeout(hold.current)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    clearTimeout(hold.current)
                    open('hold', { held: post.parts[0].text })
                  }}
                >
                  {team && !post.mine && (
                    <div className="line">
                      <Avatar id={post.sender.id} size={23} />
                      <b>{post.sender.name}</b>
                    </div>
                  )}
                  {post.parts[0].text}
                </div>
              ),
            )}
            {team && <Delegation />}
            {page === 'mochi' && !data.answered && (
              <Row
                icon={CircleHelp}
                title={decision.title}
                note="Putuskan"
                to="decision"
                tone="tile"
              />
            )}
            {page === 'result' && (
              <div className="time green">
                <Check size={16} />
                Keputusan dicatat
              </div>
            )}
            {busy && (
              <details className="activity" open>
                <summary>Aktivitas Aria</summary>
                {runs[0]?.steps.map((s) => (
                  <div className="line" key={s.id}>
                    {s.state === 'done' ? (
                      <Check size={16} />
                    ) : stopped ? (
                      <Square size={14} />
                    ) : (
                      <i className="pulse" />
                    )}
                    {s.label}
                  </div>
                ))}
              </details>
            )}
            {stopped && <div className="time">Pekerjaan ini dihentikan. Goal tetap aktif.</div>}
            {page === 'setup' && (
              <Row
                icon={Laptop}
                title="Hubungkan runtime"
                note="Pilih tempat Mochi bekerja"
                to="runtime"
              />
            )}
          </>
        )}
        <Outgoing thread={thread} />
      </div>
      {page === 'read-only' ? (
        <p className="center quiet">Percakapan ini hanya bisa dibaca.</p>
      ) : (
        <Composer thread={thread} />
      )}
    </>
  )
}

export function Compose() {
  const { id, open, data, edit } = useDemo()
  const [text, set] = useState(data.request ?? words)
  const b = crew.find((b) => b.id === data.assigned)
  const content = (
    <div className="stack">
      <div className="people">
        {crew.map((bot) => (
          <button key={bot.id} aria-pressed={b === bot} onClick={() => edit({ assigned: bot.id })}>
            <Avatar id={bot.id} size={43} />
            {bot.name}
          </button>
        ))}
      </div>
      {id === 'share' && <Row icon={Paperclip} title="Laporan mingguan.pdf" note="183 KB" />}
      <textarea
        aria-label="Tugas"
        className="field"
        rows={4}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <Action disabled={!text.trim()} onClick={() => open(botLinks[b.id], { request: text })}>
        <Send size={18} /> Kirim ke {b.name}
      </Action>
    </div>
  )
  return id === 'share' ? (
    <>
      <Header title="Bagikan ke Bot" />
      <div className="scroll">{content}</div>
    </>
  ) : (
    <Layer title="Beri tugas">{content}</Layer>
  )
}

export function ChatLayer() {
  const { id, data, edit, open, close, finish, page } = useDemo()
  const [value, set] = useState('')
  const [selected, select] = useState([])
  const [copied, copy] = useState(false)
  if (id === 'new-chat')
    return (
      <Layer title="Mulai">
        <Row icon={Send} title="Beri tugas" to="compose" />
        <Row icon={MessageCircle} title="Pilih percakapan" to="chats" />
        <Row icon={Users} title="Buat grup" to="new-group" />
        <Row icon={Bot} title="Buat Bot" to="new-bot" />
      </Layer>
    )
  if (id === 'new-group')
    return (
      <Layer title="Buat grup">
        <input
          aria-label="Nama grup"
          className="field"
          value={value}
          onChange={(e) => set(e.target.value)}
          placeholder="Nama grup"
        />
        <Group title="Pilih anggota">
          {crew.map((b) => (
            <Row
              key={b.id}
              title={b.name}
              lead={<Avatar id={b.id} />}
              selected={selected.includes(b.id)}
              onClick={() =>
                select(
                  selected.includes(b.id)
                    ? selected.filter((id) => id !== b.id)
                    : [...selected, b.id],
                )
              }
            />
          ))}
        </Group>
        <Action
          disabled={!value.trim() || !selected.length}
          onClick={() => open('team', { group: value })}
        >
          Buat grup
        </Action>
      </Layer>
    )
  if (id === 'mention')
    return (
      <Layer kind="menu" title="Sebut anggota">
        {crew.map((b) => (
          <Row
            key={b.id}
            title={b.name}
            lead={<Avatar id={b.id} />}
            onClick={() => open('team', { drafts: { ...data.drafts, team: '@' + b.name + ' ' } })}
          />
        ))}
      </Layer>
    )
  if (id === 'failed')
    return (
      <Layer title="Pesan gagal">
        <p className="tile">Kirim pratinjau ke aku dulu.</p>
        <Row
          icon={Send}
          title="Kirim ulang"
          onClick={() => finish('mochi', 'Pesan dikirim ulang')}
        />
        <Row icon={X} title="Buang pesan" tone="red" to="mochi" />
      </Layer>
    )
  if (id === 'hold')
    return (
      <Layer title="Opsi pesan">
        <p className="tile">{data.held ?? draft}</p>
        <Row icon={Reply} title="Balas" onClick={() => open('reply', { noReply: false })} />
        <Row
          icon={Copy}
          title={copied ? 'Tersalin' : 'Salin teks'}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(data.held ?? draft)
              copy(true)
            } catch {
              copy(false)
              window.getSelection()?.selectAllChildren(document.querySelector('.layer .tile'))
            }
          }}
        />
      </Layer>
    )
  if (id === 'bot-status')
    return (
      <Layer title={data.bot}>
        {!data.answered && (
          <Row icon={CircleHelp} title={decision.title} note="Perlu jawaban" to="decision" />
        )}
        <Row icon={FileText} title="Baca draf" onClick={() => open('document', { file: null })} />
        <Row icon={Bot} title="Profil Bot" to="bot" />
      </Layer>
    )
  if (id === 'group-status')
    return (
      <Layer title={data.group ?? group.title}>
        {page === 'events' && (
          <Row icon={ShieldCheck} title="Perlu izin" note="Periksa perubahan" to="permission" />
        )}
        <Row
          lead={<Avatar id="kiko" />}
          title={task.title}
          note={data.shipped ? 'Kiko · Selesai' : 'Kiko · Siap ditinjau'}
          onClick={() => open('task', reportContext(page))}
        />
        <Row icon={Users} title="Anggota grup" note={crew.map((b) => b.name).join(', ')} />
        <Row icon={MessageCircle} title="Semua percakapan" to="chats" />
      </Layer>
    )
  if (id === 'run')
    return (
      <Layer title="Langkah Aria">
        <Row icon={CircleCheck} title="Membaca laporan penjualan" note="Selesai" />
        <Row
          icon={Clock3}
          title="Merangkum tren mingguan"
          note={data.stopped ? 'Dihentikan' : 'Berjalan · 3 menit'}
        />
        {(page === 'queue' || data.queued) && !data.unqueued && (
          <Row
            icon={Clock3}
            title="Berikutnya"
            note={data.queued ?? 'Sertakan ringkasan per kota.'}
            end={
              <Icon
                plain
                icon={X}
                label="Batalkan antrean"
                onClick={() => edit({ unqueued: true })}
              />
            }
          />
        )}
        <div className="stack">
          <textarea
            className="field"
            aria-label="Arahan"
            rows={3}
            placeholder="Tambahkan arahan…"
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <div className="line">
            <Action
              disabled={!value.trim()}
              kind="soft"
              onClick={() => open('queue', { queued: value, unqueued: false })}
            >
              Antrekan
            </Action>
            <Action disabled={!value.trim()} onClick={() => finish('aria', 'Arahan diterima Aria')}>
              Arahkan
            </Action>
          </div>
          <Action kind="danger" onClick={() => open(page, { stopped: !data.stopped })}>
            {data.stopped ? 'Lanjutkan' : 'Hentikan pekerjaan ini'}
          </Action>
        </div>
      </Layer>
    )
  if (id === 'viewer')
    return (
      <Layer kind="viewer" title="Mochi.png">
        <div className="center">
          <img width="320" src={stillFace('mochi', 384)} alt="Avatar Mochi" />
        </div>
      </Layer>
    )
  if (id === 'access')
    return (
      <Layer kind="modal" title="Aktifkan Full Access?">
        <div className="stack">
          <p>
            Bot bisa menjalankan perintah dan mengubah file tanpa menunggu persetujuan untuk setiap
            langkah.
          </p>
          <Action onClick={() => finish(page, 'Full Access aktif', { full: true })}>
            Aktifkan untuk chat ini
          </Action>
          <Action kind="soft" onClick={close}>
            Batal
          </Action>
        </div>
      </Layer>
    )
  if (id === 'microphone')
    return (
      <Layer kind="modal" title="Akses mikrofon">
        <div className="stack">
          <p>Izinkan mikrofon di pengaturan perangkat untuk berbicara dengan Bot.</p>
          <Action to="compose">Ketik tugas</Action>
        </div>
      </Layer>
    )
  if (id === 'voice')
    return (
      <Layer title="Mendengarkan">
        <div className="stack center">
          <Avatar size={64} />
          <div className="wave">
            {Array.from({ length: 29 }, (_, i) => (
              <i
                key={i}
                style={{
                  height: 8 + Math.abs(Math.sin(i * 1.8)) * Math.sin((i / 29) * Math.PI) * 41,
                }}
              />
            ))}
          </div>
          <h2>Ringkas penjualan minggu ini</h2>
          <Action
            onClick={() =>
              open('compose', { request: 'Ringkas penjualan minggu ini', assigned: 'aria' })
            }
          >
            Tinjau teks
          </Action>
        </div>
      </Layer>
    )
  return (
    <Layer title="Tambahkan">
      {id === 'team-add' && <Row icon={Users} title="Sebut anggota" to="mention" />}
      <Row
        icon={Paperclip}
        title="Lampirkan file"
        onClick={() => open('attached', { noFile: false })}
      />
      <Row icon={Image} title="Foto dan gambar" to="picture" />
      <Row icon={Laptop} title="Runtime" note={data.runtime} to="runtime" />
      <Row icon={Settings2} title="Model" note={data.model} to="model" />
      <Row
        icon={ShieldCheck}
        title="Full Access"
        note={data.full ? 'Aktif' : 'Minta izin untuk tindakan sensitif'}
        onClick={() => {
          if (data.full) {
            edit({ full: false })
            close()
          } else open('access')
        }}
      />
    </Layer>
  )
}

export function Decisions() {
  const { page, open, edit, journey, finish } = useDemo()
  const { decisions } = useDecisions()
  const item = decisions[0]
  const [selected, select] = useState([])
  const [text, set] = useState('')
  const [holding, hold] = useState(false)
  const timer = useRef()
  useLayoutEffect(() => () => clearTimeout(timer.current), [])
  if (page === 'cleared')
    return (
      <>
        <Header title="Keputusan" to="work" />
        <div className="scroll center">
          <CircleCheck size={47} className="green" />
          <h2>Beres semua</h2>
          <p className="readable">
            Semua Bot sudah mendapat jawaban dan bisa melanjutkan pekerjaan.
          </p>
          <Action to={journey === 'task' ? 'result' : 'home'}>
            {journey === 'task' ? 'Lihat hasil' : 'Kembali ke chat'}
          </Action>
        </div>
      </>
    )
  function answer(i) {
    edit({ answered: item.request?.options[i] ?? text, answerIndex: i })
    send({ answered: true, option: i })
  }
  const many = page === 'multi'
  const danger = page === 'danger'
  function start() {
    hold(true)
    timer.current = setTimeout(() => finish('cleared', 'Konfirmasi diterima'), 1200)
  }
  function cancel() {
    hold(false)
    clearTimeout(timer.current)
  }
  return (
    <>
      <Header title="Perlu keputusan" to="work" />
      <div className="scroll">
        <div className="speaker">
          <Avatar size={48} />
          <div>
            <b>Mochi</b>
            <small>Studio Kecil · 4 menit lalu</small>
          </div>
        </div>
        <h1>
          {page === 'signin'
            ? 'Izinkan login ke Studio?'
            : danger
              ? 'Hapus cache pratinjau?'
              : item.title}
        </h1>
        <p className="readable">
          {page === 'signin'
            ? 'Mochi perlu membaca laporan bulanan. Izin hanya berlaku untuk permintaan ini.'
            : many
              ? 'Pilih satu atau beberapa kanal.'
              : danger
                ? 'File di folder preview-cache akan dihapus. Tindakan ini tidak bisa dibatalkan.'
                : item.detail}
        </p>
        <div className="stack rd-group">
          {item.request ? (
            <>
              {item.request.options.map((option, i) => (
                <button
                  key={i}
                  className="choice"
                  aria-pressed={selected.includes(i)}
                  onClick={() =>
                    many
                      ? select(
                          selected.includes(i) ? selected.filter((j) => i !== j) : [...selected, i],
                        )
                      : answer(i)
                  }
                >
                  {option}
                  {many ? (
                    selected.includes(i) ? (
                      <Check size={19} />
                    ) : (
                      <Square size={19} />
                    )
                  ) : (
                    <ChevronRight size={17} />
                  )}
                </button>
              ))}
              {many ? (
                <Action
                  disabled={!selected.length}
                  onClick={() =>
                    finish('cleared', selected.map((i) => item.request.options[i]).join(' · '))
                  }
                >
                  Simpan pilihan
                </Action>
              ) : (
                <div className="line">
                  <input
                    className="field"
                    aria-label="Jawaban lain"
                    placeholder="Atau tulis jawaban…"
                    value={text}
                    onChange={(e) => set(e.target.value)}
                  />
                  <Icon
                    icon={ArrowUp}
                    label="Kirim jawaban"
                    disabled={!text.trim()}
                    onClick={() => answer(-1)}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              {item.permission && <code className="tile">{item.permission.command}</code>}
              {item.signIn && (
                <Row
                  icon={Lock}
                  title={item.signIn.accounts[0].maskedUsername}
                  note={item.signIn.origin}
                />
              )}
              {danger ? (
                <Action
                  kind={'danger ' + (holding ? 'holding' : '')}
                  onPointerDown={start}
                  onPointerCancel={cancel}
                  onPointerLeave={cancel}
                  onPointerUp={cancel}
                  onKeyDown={(e) => {
                    if (!e.repeat && [' ', 'Enter'].includes(e.key)) start()
                  }}
                  onKeyUp={cancel}
                  onBlur={cancel}
                >
                  Tahan untuk mengonfirmasi
                </Action>
              ) : (
                <Action to="cleared">
                  {page === 'plan' ? 'Setujui rencana' : 'Izinkan sekali'}
                </Action>
              )}
              <Action kind="soft" onClick={() => finish('work', 'Permintaan ditolak')}>
                Tolak
              </Action>
            </>
          )}
          <Action kind="soft" onClick={() => finish('work', 'Ditunda selama satu jam')}>
            Tunda 1 jam
          </Action>
        </div>
      </div>
    </>
  )
}

export function Document() {
  const { data, open } = useDemo()
  const file = data.file ?? 'Draf pengumuman'
  return (
    <>
      <Header
        title={file}
        note={person.name + ' · Studio Kecil'}
        to={data.file ? 'files' : 'home'}
      />
      <div className="scroll stack">
        <article className="paper">
          <small>STUDIO / LAPORAN</small>
          <h1>
            {file.includes('Draf') ? 'Laporan mingguan kini tersedia' : 'Ringkasan minggu ini'}
          </h1>
          <p>
            Hai, kini kamu bisa langsung melihat penjualan dan jumlah pesanan setiap minggu di
            Studio.
          </p>
          <hr />
          <h2>128 pelanggan aktif</h2>
          <p>
            Buka Laporan, lalu pilih periode yang ingin kamu lihat. Semua angka tersedia dalam satu
            tampilan.
          </p>
        </article>
        <Action onClick={() => open('decision')}>Pilih waktu pengiriman</Action>
      </div>
    </>
  )
}
