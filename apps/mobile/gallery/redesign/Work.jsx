import { useState } from 'react'
import {
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clock3,
  Ellipsis,
  GitPullRequest,
  ListFilter,
  Pause,
  Play,
  Plus,
  Search,
  Square,
  Target,
} from 'lucide-react-native'
import { boards, columns, goals, useToday, decision, task } from '../fixtures'
import { Action, Avatar, Find, Group, Header, Icon, Layer, Row, Swipe, Tabs, useDemo } from './ui'

function Board() {
  const { data, open } = useDemo()
  return (
    <>
      <button className="line board-name" onClick={() => open('boards')}>
        {data.board}
        <ChevronDown size={18} />
      </button>
      {columns.map((column, i) => {
        const Glyph = [Circle, CircleDashed, CircleCheck][i]
        const cards = columns
          .flatMap((c) => c.cards)
          .filter((c) => (data.moved[c.id] ?? c.column) === column.id)
        return (
          <Group
            key={column.id}
            title={
              <span className="line">
                <Glyph size={16} className={['quiet', 'amber', 'green'][i]} />
                {column.name} · {cards.length}
              </span>
            }
          >
            {cards.map((t) => (
              <div className="spread ticket" key={t.id}>
                <button
                  className="grow"
                  onClick={() => open('ticket', { ticket: t })}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    open('move', { ticket: t })
                  }}
                >
                  <small>{t.key}</small>
                  {t.title}
                </button>
                <Avatar id={t.bot.id} size={25} />
                <Icon
                  icon={Ellipsis}
                  plain
                  label={'Pindahkan ' + t.key}
                  onClick={() => open('move', { ticket: t })}
                />
              </div>
            ))}
            {!cards.length && <small>Belum ada kartu</small>}
          </Group>
        )
      })}
    </>
  )
}

function Goals() {
  const { open, data } = useDemo()
  return (
    <>
      <div className="spread">
        <h1>Goal</h1>
        <Icon icon={Plus} label="Buat Goal" plain to="compose" />
      </div>
      {goals.map((goal, i) => {
        const status = data.goalStatus?.[goal.id] ?? goal.state
        return (
          <Group
            key={goal.id}
            title={
              <span className={'line ' + (status === 'running' ? 'green' : 'quiet')}>
                <Target size={16} />
                {{ running: 'Dipantau', paused: 'Dijeda', stopped: 'Dihentikan' }[status]}
              </span>
            }
          >
            <Row
              icon={Square}
              title={goal.title}
              note={i ? 'Kiko · Optimalkan ringkasan penjualan' : 'Mochi · 128 dari 200 pelanggan'}
              end={<Ellipsis size={19} />}
              onClick={() => open('goal-menu', { goal })}
            />
            {!i && <progress max="200" value="128" aria-label="Pelanggan aktif" />}
          </Group>
        )
      })}
    </>
  )
}

function Routines({ short = false }) {
  const { data, page, edit, notify, open } = useDemo()
  const { past, coming } = useToday()
  const paused = (item) => data.schedule?.[item.routineId] ?? item.paused
  return (
    <Group
      title={short ? 'Berikutnya' : 'Jadwal Routine'}
      action={short && <button onClick={() => open('routines')}>Lihat semua</button>}
    >
      {(short ? coming.slice(0, 2) : [...coming, ...past]).map((item, i) => {
        const title = paused(item) ? 'Lanjutkan' : 'Jeda'
        function toggle() {
          edit({ schedule: { ...data.schedule, [item.routineId]: !paused(item) } })
          notify(paused(item) ? 'Routine dilanjutkan' : 'Routine dijeda')
          if (page === 'routine-swipe') open('routines')
        }
        const row = (
          <Row
            key={item.routineId}
            lead={<Avatar id={item.bot.id} />}
            title={item.title}
            note={
              (paused(item) ? 'Dijeda' : item.state ? 'Selesai' : ['10.26', '12.01', '16.00'][i]) +
              ' · ' +
              item.bot.name
            }
            to={item.chat}
            end={item.state ? <Check size={18} /> : false}
          />
        )
        return item.state ? (
          row
        ) : (
          <Swipe
            key={item.routineId}
            title={'Opsi ' + item.title}
            shown={i === 0 && page === 'routine-swipe'}
            action={title}
            onAction={toggle}
          >
            {row}
          </Swipe>
        )
      })}
    </Group>
  )
}
export function Work() {
  const { page, open, data } = useDemo()
  const [search, toggle] = useState(false)
  const [q, set] = useState('')
  const [only, filter] = useState(false)
  const view = page === 'routine-swipe' ? 'routines' : page
  const list = [
    [decision.title, 'Perlu masukan', 'Mochi', 'decision', CircleHelp, 'amber'],
    [
      task.title,
      data.shipped ? 'Selesai' : 'Siap ditinjau',
      'Kiko',
      'review',
      GitPullRequest,
      'green',
    ],
    [
      'Rekap penjualan minggu ini',
      data.stopped ? 'Dihentikan' : 'Sedang bekerja',
      'Aria',
      'aria',
      data.stopped ? Square : CircleDashed,
      data.stopped ? 'quiet' : 'blue',
    ],
  ].filter(
    ([title, , bot, id]) =>
      (!data.answered || id !== 'decision') &&
      [title, bot].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <>
      <Header root title="Tugas" />
      <Tabs
        active={view}
        options={[
          ['work', 'Hari ini'],
          ['board', 'Board'],
          ['goals', 'Goal'],
          ['routines', 'Routine'],
        ]}
      />
      <div className="scroll">
        {view === 'board' ? (
          <Board />
        ) : view === 'goals' ? (
          <Goals />
        ) : view === 'routines' ? (
          <Routines />
        ) : (
          <>
            <div className="spread">
              <h2>{only ? 'Perlu tindakan' : 'Semua tugas'}</h2>
              <div className="line">
                <Icon
                  icon={Search}
                  label="Cari tugas"
                  plain
                  onClick={() => {
                    toggle(!search)
                    set('')
                  }}
                />
                <Icon
                  icon={ListFilter}
                  label="Perlu tindakan saja"
                  aria-pressed={only}
                  plain
                  onClick={() => filter(!only)}
                />
              </div>
            </div>
            {search && <Find value={q} onChange={set} focus placeholder="Cari tugas atau Bot" />}
            <Group title="Penting">
              {list
                .filter((row) => !only || row[3] !== 'aria')
                .map(([title, status, bot, to, Glyph, color], i) => (
                  <button key={to} className="todo" onClick={() => open(to)}>
                    <Glyph size={19} className={color} />
                    <span className="grow">
                      {title}
                      <small>
                        <span className={color}>{status}</span> · {bot}
                      </small>
                    </span>
                    <small>{(i + 1) * 4} m</small>
                  </button>
                ))}
              {!list.length && <p className="quiet">Tidak ada tugas yang cocok.</p>}
            </Group>
            {!only && !q && <Routines short />}
          </>
        )}
      </div>
      {view === 'work' && (
        <button className="quick-task spread" onClick={() => open('compose')}>
          <span>Tambahkan tugas…</span>
          <Plus size={22} />
        </button>
      )}
    </>
  )
}
export function WorkLayer() {
  const { id, data, open, finish } = useDemo()
  const { ticket, goal } = data
  const column = data.moved[ticket.id] ?? ticket.column
  if (id === 'boards')
    return (
      <Layer title="Pilih board">
        {boards.map((b) => (
          <Row
            key={b.id}
            icon={CalendarDays}
            title={b.name}
            selected={data.board === b.name}
            onClick={() => open('board', { board: b.name })}
          />
        ))}
      </Layer>
    )
  if (id === 'ticket')
    return (
      <Layer title={ticket.key}>
        <h2>{ticket.title}</h2>
        <Row
          lead={<Avatar id={ticket.bot.id} />}
          title={ticket.bot.name}
          note="Penanggung jawab"
          to={ticket.chat}
        />
        <Row icon={CircleDashed} title={columns[column].name} note="Pindahkan kartu" to="move" />
        <Action to={ticket.chat}>Buka percakapan</Action>
      </Layer>
    )
  if (id === 'move')
    return (
      <Layer kind="menu" title={'Pindahkan ' + ticket.key}>
        {columns.map((c) => (
          <Row
            key={c.id}
            title={c.name}
            selected={c.id === column}
            onClick={() =>
              finish('board', ticket.key + ' · ' + c.name, {
                moved: { ...data.moved, [ticket.id]: c.id },
              })
            }
          />
        ))}
      </Layer>
    )
  const active = (data.goalStatus?.[goal.id] ?? goal.state) === 'running'
  const change = (state, text) =>
    finish('goals', text, { goalStatus: { ...data.goalStatus, [goal.id]: state } })
  if (id === 'goal-stop')
    return (
      <Layer kind="modal" title="Hentikan Goal?">
        <div className="stack">
          <p>Bot berhenti memantau “{goal.title}”. Riwayatnya tetap tersimpan.</p>
          <Action kind="danger" onClick={() => change('stopped', 'Goal dihentikan')}>
            Hentikan Goal
          </Action>
          <Action kind="soft" to="goals">
            Batal
          </Action>
        </div>
      </Layer>
    )
  return (
    <Layer title={goal.title}>
      <Row
        icon={Clock3}
        title="Buka percakapan"
        to={goal.sessionId === 'kiko' ? 'task' : 'mochi'}
      />
      <Row
        icon={active ? Pause : Play}
        title={active ? 'Jeda pemantauan' : 'Lanjutkan pemantauan'}
        onClick={() =>
          change(active ? 'paused' : 'running', active ? 'Goal dijeda' : 'Goal dilanjutkan')
        }
      />
      <Row icon={Square} title="Hentikan Goal" tone="red" to="goal-stop" />
    </Layer>
  )
}
