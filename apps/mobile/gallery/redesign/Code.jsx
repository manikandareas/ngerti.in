import { useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CodeXml,
  Command,
  FileCode,
  Folder,
  GitBranch,
  GitPullRequest,
  Keyboard,
  Laptop,
  MessageCircle,
  MessageSquarePlus,
  Monitor,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  SquareTerminal,
} from 'lucide-react-native'
import { hunks, review, rows, task, useChat } from '../fixtures'
import { ProviderIcon } from '../../src/kit/provider-icon'
import {
  Action,
  Avatar,
  ChatIdentity,
  Find,
  Fold,
  Group,
  Header,
  Icon,
  Layer,
  Row,
  Swipe,
  useDemo,
} from './ui'
import { Composer, Outgoing } from './Chat'

const tasks = [
  ...rows
    .filter((r) => r.taskMode === 'code')
    .map((r, i) => [
      r.title,
      'Studio Web',
      'MacBook Pro',
      ['Review', 'Bekerja', 'Selesai'][i],
      ['14m', '9m', '40m'][i],
      ['codex', 'claude-code', 'codex'][i],
    ]),
  ['Verifikasi angka pendapatan', 'Studio Web', 'MacBook Pro', 'Perlu izin', '2m', 'codex'],
  ['Perbaiki tes ekspor CSV', 'Studio API', 'Studio Cloud', 'Ditunda', '1j', 'opencode'],
  ['Percepat halaman pelanggan', 'Studio Web', 'MacBook Pro', 'Selesai', '2j', 'claude-code'],
  ['Sinkronkan skema pesanan', 'Studio API', 'Studio Cloud', 'Ditunda', '3j', 'opencode'],
]
const allComputers = 'Semua komputer',
  allProjects = 'Semua project'
export function Code() {
  const { page, data, edit, open, finish } = useDemo()
  const [query, set] = useState('')
  const filters = [
    ['computer', data.computer],
    ['project', data.project],
  ]
  const list = (data.newTask ? [data.newTask, ...tasks] : tasks).filter(
    ([title, project, device]) =>
      (data.computer === allComputers || device === data.computer) &&
      (data.project === allProjects || project === data.project) &&
      [title, project, device].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const state = (r) =>
    data.shipped && r[0] === task.title ? 'Selesai' : (data.status?.[r[0]] ?? r[3])
  const sections = [
    ['Perlu perhatian', ['Perlu izin', 'Review']],
    ['Berjalan', ['Bekerja']],
    ['Ditunda', ['Ditunda']],
    ['Selesai', ['Selesai']],
  ]
  const [attention, ...shelves] = sections.map(([heading, states], i) => {
    const matches = list
      .filter((r) => states.includes(state(r)))
      .sort((a, b) => states.indexOf(state(a)) - states.indexOf(state(b)))
    return (
      matches.length > 0 && (
        <Fold
          key={heading + query + data.project + data.computer}
          title={heading}
          count={matches.length}
          initial={i === 0 || (i === 1 && page === 'code-swipe') || !!query}
        >
          {matches.map((r) => {
            const [title, project, device, , time, provider] = r
            const status = state(r)
            const color =
              { Review: 'green', 'Perlu izin': 'amber', Bekerja: 'blue' }[status] ?? 'quiet'
            const Glyph = status === 'Perlu izin' ? CircleAlert : CircleCheck
            const row = (
              <button
                className="code-row"
                onClick={() =>
                  open(status === 'Perlu izin' ? 'permission' : 'task', {
                    task: title,
                    returnChat: 'code',
                    currentProject: project,
                    currentComputer: device,
                    taskState: status,
                  })
                }
              >
                <span className="spread">
                  <span className="cut">{title}</span>
                  <b className={color}>
                    {status === 'Bekerja' ? <i className="pulse" /> : <Glyph size={13} />}
                    {status}
                  </b>
                </span>
                <small className="line">
                  <Laptop size={14} />
                  {device}
                  <span>·</span>
                  {project}
                  <span className="grow" />
                  {time}
                  <ProviderIcon of={provider} size={15} />
                </small>
                {status === 'Review' && (
                  <span className="line branch">
                    <GitBranch size={14} />
                    {review.branch}
                    <b className="green">+2</b>
                    <b className="red">−1</b>
                  </span>
                )}
              </button>
            )
            return title === tasks[1][0] ? (
              <Swipe
                key={title}
                title="Opsi tugas"
                shown={page === 'code-swipe'}
                action="Tunda"
                onAction={() =>
                  finish('code', 'Ditunda sampai besok', {
                    status: { ...data.status, [title]: 'Ditunda' },
                  })
                }
              >
                {row}
              </Swipe>
            ) : (
              <div key={title}>{row}</div>
            )
          })}
        </Fold>
      )
    )
  })
  return (
    <>
      <Header root title="Code">
        <Icon label="Cari tugas Code" icon={Search} to="code-search" />
      </Header>
      <div className="scroll code-list">
        {page === 'code-search' && (
          <Find
            focus
            value={query}
            onChange={set}
            placeholder="Cari tugas, project, atau komputer"
          />
        )}
        <div className="filters">
          {filters.map(([k, v]) => (
            <button key={k} onClick={() => open('code-filter', { filter: k })}>
              {v}
              <ChevronDown size={14} />
            </button>
          ))}
          <Icon icon={SlidersHorizontal} plain label="Filter Code" to="code-filter" />
        </div>
        {!list.length && (
          <div className="center stack">
            <h2>Tugas tidak ditemukan</h2>
            <Action
              kind="soft"
              onClick={() => {
                set('')
                edit({ computer: allComputers, project: allProjects })
              }}
            >
              Hapus filter
            </Action>
          </div>
        )}
        {attention}
        <div className="code-shelves">{shelves}</div>
      </div>
    </>
  )
}
function codeProgress(data) {
  if (data.task === task.title && data.shipped) return 'Selesai'
  return data.taskState === 'Review' || !data.taskState ? 'Siap ditinjau' : data.taskState
}

function CodeHeader({ title, note, to = 'task', identity }) {
  const { page } = useDemo()
  return (
    <Header title={title} note={note} to={to} identity={identity}>
      <div className="glass">
        {[
          [SquareTerminal, 'terminal', 'Terminal'],
          [GitBranch, 'review', 'Lihat perubahan'],
          [Folder, 'code-files', 'File project'],
          [MessageCircle, 'task', 'Chat tugas'],
        ].map(
          ([icon, id, label]) =>
            page !== id && <Icon key={id} plain icon={icon} label={label} to={id} />,
        )}
      </div>
    </Header>
  )
}

export function CodeTask() {
  const { data, open, scroll } = useDemo()
  const { posts } = useChat('task')
  const status = codeProgress(data)
  const original = data.task === task.title && status !== 'Bekerja'
  return (
    <>
      <CodeHeader
        identity={
          <ChatIdentity
            avatar="kiko"
            name="Kiko"
            status={status === 'Bekerja' ? 'sedang bekerja' : status}
            tone={status === 'Bekerja' ? 'pulse' : status === 'Ditunda' ? 'quiet' : 'green'}
            to="code-status"
          />
        }
        to={data.returnChat ?? 'code'}
      />
      <div className="scroll conversation code-thread" ref={scroll}>
        <div className="task-context">
          <strong>{data.task}</strong>
          <small>
            {data.currentProject ?? 'Studio Web'} · {data.currentComputer ?? 'MacBook Pro'}
          </small>
          <small>
            <GitBranch size={13} /> {review.branch}
          </small>
        </div>
        <div className="mine">{original ? posts[0].parts[0].text : data.task}</div>
        <div className="line">
          <Avatar id="kiko" size={26} />
          <strong>Kiko</strong>
          <small>· {data.runtime}</small>
        </div>
        <details className="activity">
          <summary>{original ? '3 langkah selesai' : 'Aktivitas tugas'}</summary>
          <p>Memeriksa project</p>
          <p>Membaca komponen laporan</p>
          {original && <p>Memperbarui ringkasan</p>}
        </details>
        <p>
          {original
            ? posts[1].parts[0].text
            : data.taskState === 'Bekerja'
              ? 'Aku sedang memeriksa project. Kamu bisa mengikuti progres di terminal.'
              : 'Kamu bisa melanjutkan pekerjaan ini dari sini.'}
        </p>
        {original && (
          <>
            <button className="tile spread" onClick={() => open('review')}>
              <span className="line">
                <GitBranch size={20} />1 file berubah <span className="green">+2</span>
                <span className="red">−1</span>
              </span>
              <ChevronRight size={18} />
            </button>
            <p>
              {data.shipped
                ? 'Pull request #42 sudah dibuat di Studio Web.'
                : 'Pemeriksaan selesai. Mau meninjau perubahannya?'}
            </p>
          </>
        )}
        <Outgoing thread="task" />
      </div>
      <Composer code thread="task" />
    </>
  )
}

function Syntax({ text }) {
  return text.split(/(export|function|const|return|Total|Summary|sales|orders)/g).map((token, i) =>
    i % 2 ? (
      <span
        key={i}
        className={
          ['Total', 'Summary'].includes(token)
            ? 'violet'
            : ['sales', 'orders'].includes(token)
              ? 'blue'
              : 'pink'
        }
      >
        {token}
      </span>
    ) : (
      token
    ),
  )
}
export function Review() {
  const { data, edit, open } = useDemo()
  const [expanded, set] = useState(true)
  return (
    <>
      <CodeHeader
        title="Perubahan"
        note={review.branch + ' → ' + review.base}
        to={data.returnChat === 'home' ? 'home' : 'task'}
      />
      <div className="scroll patch">
        <div className="spread totals">
          <b>1 file berubah</b>
          <span>
            <span className="green">+2</span> <span className="red">−1</span>
          </span>
        </div>
        <div className="spread filetop">
          <button className="line grow" aria-expanded={expanded} onClick={() => set(!expanded)}>
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <FileCode size={17} />
            {review.files[0].path}
          </button>
          <Icon
            plain
            label="Tandai sudah ditinjau"
            icon={data.read ? CircleCheck : Square}
            onClick={() => edit({ read: !data.read })}
          />
        </div>
        {expanded && (
          <div className="diff">
            {hunks.map((h) => (
              <div key={h.start}>
                <div className="hunk">@@ −12,4 +12,5 @@</div>
                {h.lines.map((line) => {
                  const key = line.kind + line.line
                  return (
                    <div key={key}>
                      <button
                        className={'diffline ' + line.kind}
                        onClick={() => open('code-comment', { line })}
                      >
                        <span>{line.line}</span>
                        <span>{{ add: '+', del: '−', same: ' ' }[line.kind]}</span>
                        <code>
                          <Syntax text={line.text} />
                        </code>
                      </button>
                      {data.comments
                        .filter((c) => c.key === key)
                        .map((c, i) => (
                          <p className="tile" key={i}>
                            {c.text}
                          </p>
                        ))}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
        <Row
          icon={MessageSquarePlus}
          title={data.comments.length ? data.comments.length + ' komentar' : 'Komentari baris'}
          note="Ketuk baris untuk menambahkan catatan"
          onClick={() => open('code-comment', { line: hunks[0].lines[2] })}
        />
      </div>
      <div className="foot">
        <Action to="ship">
          <GitPullRequest size={19} />
          Kirim perubahan
        </Action>
      </div>
    </>
  )
}
export function Project() {
  const [file, select] = useState('')
  return (
    <>
      <CodeHeader title="File project" note={review.branch} />
      <div className="scroll">
        <Group title="Studio Web">
          <Row
            icon={Folder}
            title="src"
            note="1 file berubah"
            onClick={() => select(file ? '' : review.files[0].path)}
          />
          {[review.files[0].path, 'package.json', 'README.md'].map((name) => (
            <Row
              key={name}
              icon={FileCode}
              title={name}
              selected={name === file}
              onClick={() => select(name)}
            />
          ))}
        </Group>
        {file && (
          <div className="tile">
            <small>{file}</small>
            <pre>
              {file === 'package.json'
                ? '{"name":"studio-web","private":true}'
                : file === 'README.md'
                  ? '# Studio Web\nLaporan penjualan mingguan'
                  : hunks[0].lines
                      .filter((l) => l.kind !== 'del')
                      .map((l) => l.text)
                      .join('\n')}
            </pre>
            {file === review.files[0].path && (
              <Action kind="soft" to="review">
                Lihat perubahan
              </Action>
            )}
          </div>
        )}
      </div>
    </>
  )
}
export function Terminal() {
  const { open, data } = useDemo()
  const [keyboard, toggle] = useState(false),
    [line, set] = useState(''),
    [lines, add] = useState([])
  return (
    <>
      <CodeHeader title="Terminal" note={data.currentComputer ?? 'MacBook Pro'} />
      <div className="scroll term">
        <p>
          <span className="green">➜</span> <span className="blue">studio-web</span> git:(
          <span className="pink">{review.branch}</span>) bun run check
        </p>
        <p>
          <b className="green">✓</b> TypeScript · 0 errors
          <br />
          <b className="green">✓</b> Lint · 0 errors
        </p>
        <p className="green">
          PASS <span> src/summary.test.tsx</span>
        </p>
        <p>
          {' '}
          ✓ renders order count
          <br /> ✓ formats weekly sales
        </p>
        <p>
          Tests <span className="green">2 passed</span> (2)
          <br />
          Time 438 ms
        </p>
        {lines.map((l, i) => (
          <p key={i}>
            $ {l}
            <br />
            <span className="quiet">Pratinjau · Perintah tidak dijalankan.</span>
          </p>
        ))}
        <p>
          <span className="green">➜</span> <span className="blue">studio-web</span>{' '}
          <span className="cursor">▍</span>
        </p>
      </div>
      <div className="foot">
        {keyboard && (
          <form
            className="line"
            onSubmit={(e) => {
              e.preventDefault()
              if (line.trim()) {
                add([...lines, line])
                set('')
              }
            }}
          >
            <input
              className="field"
              autoFocus
              aria-label="Input terminal simulasi"
              value={line}
              onChange={(e) => set(e.target.value)}
            />
            <button aria-label="Kirim">
              <ArrowUp />
            </button>
          </form>
        )}
        <div className="spread">
          <button
            onClick={() =>
              open('task', {
                drafts: {
                  ...data.drafts,
                  task: 'Hasil pemeriksaan Studio Web — 2 tes lulus, 0 error.',
                },
              })
            }
          >
            Lampirkan output ke chat
          </button>
          <Icon label="Keyboard" icon={Keyboard} onClick={() => toggle(!keyboard)} />
        </div>
      </div>
    </>
  )
}
export function Remote() {
  const { page } = useDemo()
  return (
    <>
      <Header
        title="MacBook Pro"
        note={page === 'control' ? 'Kamu memegang kendali' : 'Hanya melihat'}
        to="computers"
      />
      <div className="scroll center">
        <div className="monitor">
          <div className="line">
            <i />
            <i />
            <i /> Studio Web
          </div>
          <div className="line">
            <div>
              src
              <br />
              summary.tsx
              <br />
              styles.css
            </div>
            <pre>
              {hunks[0].lines
                .filter((l) => l.kind !== 'del')
                .map((l) => l.text)
                .join('\n')}
            </pre>
          </div>
          <p>✓ 2 tests passed</p>
        </div>
        <small>Pratinjau layar · MacBook Pro</small>
      </div>
      <div className="foot">
        <Action to={page === 'control' ? 'remote' : 'control'}>
          <Monitor size={20} />
          {page === 'control' ? 'Lepaskan kendali' : 'Ambil kendali'}
        </Action>
      </div>
    </>
  )
}

export function CodeLayer() {
  const { id, data, edit, open, close, finish } = useDemo()
  const [value, set] = useState(id === 'ship' ? data.task : '')
  const [draft, toggle] = useState(false)
  const [filter, choose] = useState(data.filter ?? 'computer')
  if (id === 'code-status') {
    const status = codeProgress(data)
    return (
      <Layer title="Status tugas">
        <Row lead={<Avatar id="kiko" />} title={data.task} note={'Kiko · ' + status} />
        <Row
          icon={Laptop}
          title={data.currentProject ?? 'Studio Web'}
          note={data.currentComputer ?? 'MacBook Pro'}
        />
        {status === 'Bekerja' && (
          <Row
            icon={SquareTerminal}
            title="Memeriksa project"
            note="Lihat progres di terminal"
            to="terminal"
          />
        )}
        {status === 'Ditunda' && <Row icon={CircleAlert} title="Ditunda sampai besok" />}
        {data.task === task.title && status !== 'Bekerja' && (
          <Row
            icon={GitBranch}
            title={data.shipped ? 'Pull request #42' : 'Lihat perubahan'}
            note="1 file berubah · +2 −1"
            to="review"
          />
        )}
        <Row icon={Folder} title="File project" note={review.branch} to="code-files" />
      </Layer>
    )
  }
  if (id === 'code-filter')
    return (
      <Layer kind="menu" title="Filter Code">
        <div className="line">
          {['computer', 'project'].map((key) => (
            <button
              className={key === filter ? 'link' : 'quiet'}
              key={key}
              onClick={() => choose(key)}
            >
              {key === 'computer' ? 'Komputer' : 'Project'}
            </button>
          ))}
        </div>
        {(filter === 'computer'
          ? [allComputers, 'MacBook Pro', 'Studio Cloud']
          : [allProjects, 'Studio Web', 'Studio API']
        ).map((v) => (
          <Row
            key={v}
            title={v}
            selected={data[filter] === v}
            onClick={() => {
              edit({ [filter]: v })
              close()
            }}
          />
        ))}
      </Layer>
    )
  if (id === 'new-code')
    return (
      <Layer title="Tugas Code baru">
        <div className="stack">
          <label>
            Project
            <select
              className="field"
              value={data.newProject ?? 'Studio Web'}
              onChange={(e) => edit({ newProject: e.target.value })}
            >
              <option>Studio Web</option>
              <option>Studio API</option>
            </select>
          </label>
          <textarea
            className="field"
            aria-label="Deskripsi tugas"
            placeholder="Apa yang perlu dikerjakan?"
            rows={4}
            value={data.codeDraft ?? task.title}
            onChange={(e) => edit({ codeDraft: e.target.value })}
          />
          <Row icon={Command} title="Runtime" note={data.runtime + ' · MacBook Pro'} to="runtime" />
          <Row icon={CodeXml} title="Model" note={data.model} to="model" />
          <Action
            disabled={data.codeDraft?.trim() === ''}
            onClick={() => {
              const title = data.codeDraft ?? task.title
              const project = data.newProject ?? 'Studio Web'
              open('task', {
                task: title,
                currentProject: project,
                currentComputer: 'MacBook Pro',
                returnChat: 'code',
                taskState: 'Bekerja',
                newTask:
                  title === task.title
                    ? null
                    : [title, project, 'MacBook Pro', 'Bekerja', '1m', 'codex'],
              })
            }}
          >
            Mulai tugas
          </Action>
        </div>
      </Layer>
    )
  if (id === 'code-comment') {
    const line = data.line ?? hunks[0].lines[2]
    return (
      <Layer title="Komentari baris">
        <div className="stack">
          <small>
            {review.files[0].path} · Baris {line.line}
          </small>
          <code className="tile">{line.text}</code>
          <textarea
            rows={4}
            className="field"
            value={value}
            aria-label="Komentar"
            placeholder="Catatan untuk Kiko…"
            onChange={(e) => set(e.target.value)}
          />
          <Action
            disabled={!value.trim()}
            onClick={() =>
              finish('review', 'Komentar ditambahkan', {
                comments: [...data.comments, { key: line.kind + line.line, text: value }],
              })
            }
          >
            Tambah komentar
          </Action>
        </div>
      </Layer>
    )
  }
  return (
    <Layer title="Kirim perubahan">
      <div className="stack">
        <p className="line">
          <GitBranch size={17} />
          {review.branch} → {review.base}
        </p>
        <label>
          Judul pull request
          <input className="field" value={value} onChange={(e) => set(e.target.value)} />
        </label>
        <label>
          Ringkasan
          <textarea
            rows={3}
            className="field"
            defaultValue="Tampilkan jumlah pesanan di sebelah pendapatan mingguan."
          />
        </label>
        <Row
          icon={GitPullRequest}
          title="Simpan sebagai draf"
          selected={draft}
          onClick={() => toggle(!draft)}
        />
        <Action
          disabled={!value.trim()}
          onClick={() =>
            finish('task', draft ? 'Draf #42 disimpan' : 'Pull request #42 dibuat', {
              shipped: true,
            })
          }
        >
          <Send size={18} />
          {draft ? 'Buat draf' : 'Buat pull request'}
        </Action>
      </div>
    </Layer>
  )
}
