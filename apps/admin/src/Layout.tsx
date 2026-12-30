import { useState } from 'react'
import {
  Activity01Icon,
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  Coins01Icon,
  ComputerIcon,
  DashboardSquare01Icon,
  DollarCircleIcon,
  Logout01Icon,
  Mail01Icon,
  Menu01Icon,
  Moon02Icon,
  RefreshIcon,
  Search01Icon,
  Settings02Icon,
  Shield01Icon,
  Sun03Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons'
import { isPeople } from './navigation'
import { Brand, Icon, Modal, time } from './ui'
import { ConversionReport } from './Waitlist'
import type { Desk, Page } from './ui'
import type { ReactNode } from 'react'

const icons = {
  Waitlist: Mail01Icon,
  Users: UserGroupIcon,
  Overview: DashboardSquare01Icon,
  'Usage & credits': Coins01Icon,
  'Cloud Computers': ComputerIcon,
  Billing: DollarCircleIcon,
  Incidents: AlertCircleIcon,
  'Audit Logs': Activity01Icon,
  Settings: Settings02Icon,
}
const groups: { title: string; pages: Page[] }[] = [
  { title: 'People', pages: ['Waitlist', 'Users'] },
  {
    title: 'Operations',
    pages: ['Overview', 'Usage & credits', 'Cloud Computers', 'Billing', 'Incidents'],
  },
  { title: 'System', pages: ['Audit Logs', 'Settings'] },
]

export function ReportingPeriod({ desk }: { desk: Desk }) {
  return (
    <select
      className="compact"
      value={desk.query.days ?? 14}
      aria-label="Reporting period"
      onChange={(e) => desk.filter({ ...desk.query, days: Number(e.target.value) as 7 | 14 | 30 })}
    >
      {[7, 14, 30].map((d) => (
        <option key={d} value={d}>
          Last {d} days
        </option>
      ))}
    </select>
  )
}

export function Layout({
  desk,
  page,
  selectPage,
  logout,
  refresh,
  children,
  allTeams,
  clearCase,
}: {
  desk: Desk
  page: Page
  selectPage: (p: Page) => void
  logout: () => void
  refresh: () => void
  allTeams: () => void
  children: ReactNode
  clearCase: () => void
}) {
  const { data, caseRef, search, navigate, loading, back } = desk
  const [mobile, setMobile] = useState(false)
  const [ink, setInk] = useState(document.documentElement.classList.contains('ink'))
  const teamId = data.detail?.team.id
  const stopped = !!data.global.stops.all || !data.gates.all
  const profile = page === 'Users' && data.detail
  const group = groups.find((g) => g.pages.includes(page))!.title
  const badge = (p: Page) =>
    p === 'Waitlist' ? data.pendingApplications : p === 'Incidents' ? data.overview.openCases : 0
  const title = profile ? 'User details' : page
  const subtitle =
    page === 'Waitlist'
      ? 'Review applications, send invitations and track sign-ups.'
      : page === 'Users'
        ? 'Manage access, AI credits and Computer time for each workspace.'
        : (data.detail?.team.label ?? 'All teams')

  const nav = (
    <>
      <Brand />
      <button
        className="finder"
        onClick={() => {
          setMobile(false)
          search()
        }}
        aria-keyshortcuts="Control+k Meta+k"
      >
        <Icon i={Search01Icon} size={16} />
        <span>Find a user or case</span>
        <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>
      <nav aria-label="Admin">
        {groups.map((g) => (
          <div key={g.title}>
            <h2>{g.title}</h2>
            {g.pages.map((p) => (
              <button
                key={p}
                aria-current={page === p ? 'page' : undefined}
                onClick={() => {
                  setMobile(false)
                  selectPage(p)
                }}
              >
                <Icon i={icons[p]} size={19} />
                {p}
                {badge(p) > 0 && <b>{badge(p)}</b>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="nav-bottom">
        <button
          className="quiet"
          onClick={() => {
            const selected = !ink
            document.documentElement.classList.toggle('ink', selected)
            localStorage.setItem('ngertiin-admin-theme', selected ? 'ink' : 'paper')
            setInk(selected)
          }}
        >
          <Icon i={ink ? Sun03Icon : Moon02Icon} />
          {ink ? 'Switch to Paper' : 'Switch to Ink'}
        </button>
        <div className="owner">
          <span>
            <Icon i={Shield01Icon} size={18} />
          </span>
          <div className="grow">
            <strong>Cloud Owner</strong>
            <small>Account · {data.owner}</small>
          </div>
          <button aria-label="Sign out" title="Sign out" className="icon" onClick={logout}>
            <Icon i={Logout01Icon} />
          </button>
        </div>
      </div>
    </>
  )
  return (
    <div className="shell">
      <aside className="sidebar">{nav}</aside>
      {mobile && (
        <Modal title="Navigation" className="navigation-menu" close={() => setMobile(false)}>
          <div className="mobile-nav">{nav}</div>
        </Modal>
      )}
      <div className="workspace">
        <div className="topbar">
          <button
            className="icon mobile"
            aria-label="Open navigation"
            onClick={() => setMobile(true)}
          >
            <Icon i={Menu01Icon} />
          </button>
          <div className="breadcrumb">
            {profile && back ? (
              <button className="row-link" onClick={back.open}>
                <Icon i={ArrowLeft01Icon} size={16} /> {back.label}
              </button>
            ) : (
              <span>{group}</span>
            )}
            <Icon i={ArrowRight01Icon} size={14} />
            <strong>{title}</strong>
          </div>
          <div className="grow" />
          {!isPeople(page) && (
            <select
              className="team-select"
              aria-label="Organization"
              value={teamId ?? ''}
              onChange={(e) => (e.target.value ? navigate(page, e.target.value) : allTeams())}
            >
              <option value="">All teams</option>
              {desk.choices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
          <span className="updated subtle">
            {loading ? 'Updating…' : 'Updated ' + time(data.at)}
          </span>
          <button className="icon mobile" aria-label="Find a user or case" onClick={search}>
            <Icon i={Search01Icon} />
          </button>
          <button
            className="icon"
            aria-label="Refresh data"
            title="Refresh data"
            disabled={loading}
            onClick={refresh}
          >
            <Icon i={RefreshIcon} size={16} />
          </button>
          <div className="scope" title={stopped ? 'Cloud work stopped' : 'Connected'}>
            <span className={'dot ' + (stopped ? 'halt' : '')} />
            {data.environment}
          </div>
        </div>
        <main className="content" aria-busy={loading}>
          {!profile && (
            <header className="page-header">
              <div>
                <h1>{title}</h1>
                <p>{subtitle}</p>
              </div>
              {page === 'Waitlist' && (
                <ConversionReport desk={desk}>
                  <ReportingPeriod desk={desk} />
                </ConversionReport>
              )}
              {['Overview', 'Billing', 'Usage & credits'].includes(page) && (
                <ReportingPeriod desk={desk} />
              )}
            </header>
          )}
          {caseRef && (
            <div className="case-context">
              <button
                className="row-link"
                onClick={() => navigate(caseRef.startsWith('OPS-') ? 'Audit Logs' : 'Incidents')}
              >
                Case <code>{caseRef}</code>
              </button>
              <button className="icon" aria-label="Clear case" onClick={clearCase}>
                <Icon i={Cancel01Icon} size={15} />
              </button>
            </div>
          )}
          {stopped && (
            <p className="callout">
              New Cloud work is stopped across all teams. Cleanup and reconciliation remain
              available.
            </p>
          )}
          {children}
        </main>
        <div className="mobile quick-nav" role="navigation" aria-label="Shortcuts">
          {(['Waitlist', 'Users', 'Overview'] as const).map((p) => (
            <button
              key={p}
              aria-current={page === p ? 'page' : undefined}
              onClick={() => selectPage(p)}
            >
              <Icon i={icons[p]} size={19} />
              {p}
            </button>
          ))}
          <button onClick={() => setMobile(true)}>
            <Icon i={Menu01Icon} size={19} />
            More
          </button>
        </div>
      </div>
    </div>
  )
}
