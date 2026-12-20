import { createRoot } from 'react-dom/client'
import { AgentAvatar } from '../../../web/src/components/agent/AgentAvatar'
import { optionChip } from '../../../web/src/components/agent/panel/composerMentionChips'
import { Button } from '../../../web/src/components/ui/button'
import { Input } from '../../../web/src/components/ui/input'
import { Checkbox } from '../../../web/src/components/ui/checkbox'
import {
  ArrowRight,
  Mail,
  Check,
  ChevronRight,
  Cookie,
  Download,
  Lock,
  Signal,
  Wifi,
  BatteryFull,
  FileCode2,
} from 'lucide-react'
import { avatar } from '../../../www/src/team'
import { encodePixelAvatar } from '../../../../packages/pixel-avatar/recipe'
import './north.css'
const milo = encodePixelAvatar(avatar('tangerine'))
const pip = encodePixelAvatar({
  ...avatar('mint'),
  seed: 'pip-v2',
  shape: 'round',
  color: 'sky',
  accessory: 'antenna',
  face: 'sparkle',
  animation: 'bounce',
  blush: true,
  outline: true,
})
function Star() {
  return (
    <svg viewBox="0 0 32 32" width="27" height="27">
      <path
        d="M16 0L19 11L29 3L21 13L32 16L21 19L29 29L19 21L16 32L13 21L3 29L11 19L0 16L11 13L3 3L13 11Z"
        fill="#fc6628"
      />
    </svg>
  )
}
function Word() {
  return (
    <div className="word">
      <Star />
      Studio North
    </div>
  )
}
function Scape() {
  return (
    <svg viewBox="0 0 360 112" preserveAspectRatio="none" className="scape">
      <defs>
        <linearGradient id="lake" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#badfea" />
          <stop offset="1" stopColor="#fcf3d6" />
        </linearGradient>
      </defs>
      <rect width="360" height="112" fill="url(#lake)" />
      <circle cx="242" cy="49" r="27" fill="#ff8545" />
      <path d="M0,65L72,46 96,51 116,46 178,66 224,61 245,69 302,48 360,38V92H0Z" fill="#71a8a4" />
      <path d="M0,36L64,55 130,62 199,82H0Z" fill="#317d70" />
      <path d="M360,44L300,55 250,71 216,80H360Z" fill="#25695e" />
      <path d="M0,75H360V112H0Z" fill="#7ec1ce" />
      <path
        fill="#eaf2d5"
        d="M0,78H360V80H0Z M175,84H256V86H175Z M195,91H271V92H195Z M221,99H251V101H221Z"
      />
      <path fill="#143e3f" d="M0,58Q77,60 158,99L198,112H0Z M360,72Q301,83 263,112H360Z" />
      {[7, 15, 28, 37, 40, 50, 54, 73, 84, 94, 118, 288, 315, 330, 339, 359].map((x, i) => (
        <path
          key={x}
          fill="#143e3f"
          transform={`translate(${x} ${x < 160 ? 61 + x * 0.31 : 90 + (360 - x) * 0.31}) scale(${0.42 + 0.33 * Math.cos(i * 3)})`}
          d="M-13 5L-6 -13H-11L-4 -28H-8L0 -54L8 -28H4L11 -13H6L13 5Z"
        />
      ))}
      <path
        fill="none"
        stroke="#23434a"
        strokeWidth="1.8"
        d="M165 35l5 3 6-4m-36-9 6 3 5-4m13-6 4 2 5-3"
      />
    </svg>
  )
}
function Mobile({ ok = false }) {
  return (
    <div className="handset">
      <div className="status">
        <b>9:41</b>
        <i />
        <Signal size={15} fill="currentColor" />
        <Wifi size={15} />
        <BatteryFull size={19} />
      </div>
      <div className="snbar">
        <Word />
        <div className="menu">
          <span />
          <span />
        </div>
      </div>
      <Scape />
      <div className="formbody">
        {ok ? (
          <div className="joined">
            <div>
              <Check size={32} strokeWidth={3} />
            </div>
            <h2>You’re on the list</h2>
            <p>Check your inbox for an invite.</p>
          </div>
        ) : (
          <>
            <h2>Join the waitlist</h2>
            <p>Get early access to our design studio.</p>
            <label htmlFor="mail">Work email</label>
            <div className="entry">
              <Mail size={17} />
              <Input id="mail" name="email" readOnly type="email" value="alex@example.org" />
            </div>
            <Button size="lg" className="join">
              Join
              <ArrowRight size={17} />
            </Button>
          </>
        )}
      </div>
      <div className="notice">
        <Cookie size={21} />
        <div>
          <b>Cookie preferences</b>
          <p>We use cookies to remember your settings.</p>
        </div>
        <Button variant="secondary" size="sm">
          OK
        </Button>
      </div>
      <div className="address">
        <Lock size={12} />
        studionorth.example
      </div>
      <div className="handle" />
    </div>
  )
}
const people = [
  ['Ada Rivera', 'Organic'],
  ['Noah Lim', 'Referral'],
  ['Ada Rivera', 'Invite', 'Duplicate'],
  ['Zoe Park', 'Invite'],
  ['Eli Cruz', 'Organic'],
]
function List({ state }) {
  const saved = state === 'export',
    filtered = state !== 'open'
  return (
    <div className="list">
      <div className="snbar">
        <Word />
        <ChevronRight size={15} /> Launch
      </div>
      <div className="listbody">
        <header>
          <h2>Waitlist</h2>
          <Button size="sm" style={{ background: saved ? '#09745a' : '#162928' }}>
            {saved ? <Check size={15} /> : <Download size={15} />}
            {saved ? 'CSV exported' : 'Export CSV'}
          </Button>
        </header>
        <div className="counts">
          {[
            ['Signups', '1,258'],
            ['Duplicates', '18'],
            ['Unique contacts', '1,240'],
          ].map(([name, n]) => (
            <div key={name}>
              {name}
              <b>{n}</b>
            </div>
          ))}
        </div>
        <div className="filter">
          <Checkbox checked={filtered} readOnly />
          Unique only<span>{filtered ? '1,240' : '1,258'} rows</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Source</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {people
              .filter((p) => !filtered || !p[2])
              .slice(0, 4)
              .map(([name, source, flag]) => (
                <tr key={name + source}>
                  <td>{name}</td>
                  <td>{source}</td>
                  <td>
                    <span className={flag ? 'double' : 'yes'}>{flag || 'Verified'}</span>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
function Tablet() {
  return (
    <div className="checks">
      <span>
        <FileCode2 size={17} />
        launch-web / signup.spec.ts
      </span>
      <h2>Mobile signup</h2>
      {[320, 375, 430].map((v) => (
        <div className="result" key={v}>
          <Check size={16} strokeWidth={3} />
          {v} px<b>Passed</b>
        </div>
      ))}
    </div>
  )
}
function Fixture() {
  return (
    <div className="north">
      {['entry', 'success', 'open', 'filter', 'export', 'checks'].map((id) => (
        <div key={id} id={'north-' + id}>
          {id === 'checks' ? (
            <Tablet />
          ) : id === 'entry' || id === 'success' ? (
            <Mobile ok={id === 'success'} />
          ) : (
            <List state={id} />
          )}
        </div>
      ))}
      <div id="starters">
        <AgentAvatar avatar={milo} agentId="gallery-bot" showBadge={false} size={22} />
        <AgentAvatar avatar={pip} agentId="pip" size={27} showBadge={false} />
      </div>
    </div>
  )
}
const root = document.createElement('div')
root.id = 'studio-data'
document.body.append(root)
createRoot(root).render(<Fixture />)
window.typeBrief = () => {
  const input =
    document.querySelector('.atlas-composer[contenteditable]') ||
    document.querySelector('[role="textbox"][contenteditable]')
  const chip = optionChip(
    { kind: 'bot', session: { sessionId: 'gallery-bot', title: 'Milo' } },
    'secondary-sidebar-gallery',
    ['gallery-bot'],
  )
  chip.id = 'milo'
  chip.prepend(document.querySelector('#starters>span').cloneNode(true))
  const body = document.createElement('span')
  body.id = 'intent'
  body.textContent =
    ', fix mobile signup, clean up the waitlist and prepare the launch email. Don’t send anything until I approve.'
  input.replaceChildren(chip, body)
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
