import { useState } from 'react'
import {
  Activity01Icon,
  AiBrain03Icon,
  AlertCircleIcon,
  Cancel01Icon,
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
import { Brand, Icon, Modal, pages, time } from './ui'
import type { Desk, Page } from './ui'
import type { ReactNode } from 'react'

const icons = [
  DashboardSquare01Icon,
  UserGroupIcon,
  Mail01Icon,
  AiBrain03Icon,
  ComputerIcon,
  DollarCircleIcon,
  AlertCircleIcon,
  Activity01Icon,
  Settings02Icon,
]
export function Layout({
  desk,
  page,
  loading,
  logout,
  refresh,
  children,
  allTeams,
  clearCase,
}: {
  desk: Desk
  page: Page
  loading: boolean
  logout: () => void
  refresh: () => void
  allTeams: () => void
  children: ReactNode
  clearCase: () => void
}) {
  const { data, query, caseRef, search, navigate, filter } = desk
  const [mobile, setMobile] = useState(false)
  const [ink, setInk] = useState(document.documentElement.classList.contains('ink'))
  const teamId = data.detail?.team.id
  const stopped = !!data.global.stops.all || !data.gates.all
  const nav = (
    <>
      <Brand />
      <div className="scope">
        <span>{data.environment}</span>
        <span className={'dot ' + (stopped ? 'halt' : '')} />
        {stopped ? 'Stopped' : 'Connected'}
      </div>
      <nav>
        {pages.map((p, i) => (
          <button
            key={p}
            className={p === 'Incidents' ? 'break-before' : ''}
            aria-current={page === p ? 'page' : undefined}
            onClick={() => {
              setMobile(false)
              navigate(p)
            }}
          >
            <Icon i={icons[i]!} size={19} />
            <span>{p}</span>
            {p === 'Incidents' && data.overview.openCases > 0 && <b>{data.overview.openCases}</b>}
          </button>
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
            <Icon i={Shield01Icon} size={19} />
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
        <Modal title="Navigation" close={() => setMobile(false)}>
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
          <button className="finder" onClick={search} aria-label="Find a customer or case">
            <Icon i={Search01Icon} />
            <span>Find a customer or case</span>
            <kbd>⌘ K</kbd>
          </button>
          <span className="grow" />
          <span className="mobile subtle">{data.environment}</span>
          {page !== 'Waitlist' && (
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
          <button
            className="icon"
            aria-label="Refresh data"
            title="Refresh data"
            disabled={loading}
            onClick={refresh}
          >
            <Icon i={RefreshIcon} />
          </button>
        </div>
        <main className="content" aria-busy={loading}>
          <header className="page-header">
            <div>
              <h1>{page}</h1>
              <small>
                {loading ? 'Updating…' : 'Updated ' + time(data.at)} ·{' '}
                {page === 'Waitlist'
                  ? 'Private invitations'
                  : (data.detail?.team.label ?? 'All teams')}
              </small>
            </div>
            {['Overview', 'Waitlist', 'Billing', 'AI & Credits'].includes(page) && (
              <select
                className="compact"
                value={query.days ?? 14}
                aria-label="Reporting period"
                onChange={(e) => filter({ ...query, days: Number(e.target.value) as 7 | 14 | 30 })}
              >
                {[7, 14, 30].map((d) => (
                  <option key={d} value={d}>
                    Last {d} days
                  </option>
                ))}
              </select>
            )}
          </header>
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
      </div>
    </div>
  )
}
