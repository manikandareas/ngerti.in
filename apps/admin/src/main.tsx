import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { expired, explain, request, RequestError } from './api'
import { Customers } from './Customers'
import { Emergency } from './Emergency'
import { Billing, Credits } from './Funding'
import { Layout } from './Layout'
import { createNavigation, isPeople, section } from './navigation'
import type { Route } from './navigation'
import { Computers, Incidents } from './Operations'
import { Overview } from './Overview'
import { Review } from './Review'
import { Audit, Settings } from './Settings'
import { SignIn } from './SignIn'
import { Brand, Icon, Modal } from './ui'
import { Waitlist } from './Waitlist'
import './style.css'

import type { Access, Dashboard, Query } from './api'
import type { Change, Desk, Page } from './ui'

const theme = localStorage.getItem('ngertiin-admin-theme')
document.documentElement.classList.toggle(
  'ink',
  theme === 'ink' || (!theme && matchMedia('(prefers-color-scheme: dark)').matches),
)
type Snapshot = Route & {
  data: Dashboard
  choices: Desk['choices']
  back?: Desk['back']
  edit?: boolean
}

type Notice = { message: string; invitation?: string }

function successMessage(item: Change): Notice {
  const command = item.command
  if (command.action === 'invite' || command.action === 'resend_invite') {
    const label = command.action === 'invite' ? 'Invitation approved for ' : 'Resend requested for '
    return { message: label + item.target + '.', invitation: command.email }
  }
  if (command.action === 'adjust_allowance' || command.action === 'grant')
    return { message: 'Allowance updated for ' + item.target + '.' }
  if (command.action === 'revoke_invite')
    return { message: 'Invitation revoked for ' + item.target + '.' }
  return { message: item.title + ' · Recorded.' }
}

function App() {
  const [view, setView] = useState<Snapshot>()
  const [status, setStatus] = useState<'checking' | 'anonymous' | 'recovery' | 'ready' | 'failed'>(
    'checking',
  )
  const [emergency, setEmergency] = useState<Access>()
  const [busy, setBusy] = useState(false)
  const [find, setFind] = useState(false)
  const [item, setItem] = useState<Change>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<Notice>()
  const version = useRef(0)
  const [history] = useState(createNavigation)

  function reset(recover = false) {
    ++version.current
    if (view || emergency) history.clear()
    setView(undefined)
    setEmergency(undefined)
    setFind(false)
    setItem(undefined)
    setError('')
    setNotice(undefined)
    setBusy(false)
    setStatus(recover ? 'recovery' : 'anonymous')
  }
  async function load(
    page: Page,
    query: Query,
    ref?: string,
    mode: 'push' | 'replace' | 'back' = 'push',
    edit = false,
  ) {
    const id = ++version.current
    setBusy(true)
    setError('')
    if (mode !== 'replace') {
      setNotice(undefined)
      setItem(undefined)
    }
    try {
      const data = await request<Dashboard>(
        'dashboard',
        ref?.startsWith('NG-') ? { ...query, lookup: ref } : query,
      )
      if (id !== version.current) return
      const teamId = data.detail?.team.id
      const caseRef = data.matchedRef ?? ref
      const match = data.detail?.members.find((m) => m.match)
      const saved: Query = {
        ...query,
        teamId,
        ...(teamId || caseRef ? { lookup: caseRef ? undefined : match?.id } : {}),
        ...(data.waitlist && { waitlist: { ...query.waitlist, page: data.waitlist.page } }),
        ...(data.directory && { directory: { ...query.directory, page: data.directory.page } }),
      }
      // Only the navigation labels survive a team switch. The API returns
      // fresh details, cases and history for the selected organization only.
      const choices = data.teams.map(({ id, label }) => ({ id, label }))
      if (teamId && view) {
        for (const t of view.choices) if (t.id !== teamId && choices.length < 51) choices.push(t)
      }
      const route = { query: saved, caseRef, page }
      const { back, scroll } = history.save(route, mode === 'push')
      document.title = page + ' · Ngertiin Admin'
      setView({ data, choices, ...route, back, edit })
      setEmergency(undefined)
      setFind(false)
      setStatus('ready')
      if (
        mode !== 'replace' ||
        saved.directory?.page !== view?.query.directory?.page ||
        saved.waitlist?.page !== view?.query.waitlist?.page
      ) {
        requestAnimationFrame(() => window.scrollTo(0, mode === 'back' ? scroll : 0))
      }
    } catch (err) {
      if (id !== version.current) return
      if (err instanceof RequestError && err.code === 'owner_session_required') {
        reset()
        return
      }
      if (
        err instanceof RequestError &&
        ['controls_unavailable', 'owner_unavailable'].includes(err.code)
      ) {
        try {
          const minimal = await request<Access>('session')
          if (id !== version.current) return
          setEmergency(minimal)
          setView(undefined)
          setFind(false)
          setItem(undefined)
          setStatus('ready')
          return
        } catch (second) {
          if (id !== version.current) return
          if (expired(second)) {
            reset()
            return
          }
        }
      }
      setError(explain(err))
      if (!view) setStatus('failed')
    } finally {
      if (id === version.current) setBusy(false)
    }
  }
  async function boot() {
    setStatus('checking')
    setError('')
    try {
      const access = await request<Access>('session')
      if (access.stopOnly) {
        setEmergency(access)
        setStatus('ready')
        return
      }
      const route = history.current()
      await load(route.page, route.query, route.caseRef, 'replace')
    } catch (err) {
      if (expired(err)) reset()
      else {
        setStatus('failed')
        setError(explain(err))
      }
    }
  }
  async function logout(recover = false) {
    try {
      await request('logout')
      reset(recover)
    } catch (err) {
      if (expired(err)) reset(recover)
      else setError('Sign-out failed. Retry before leaving this device.')
    }
  }
  useEffect(() => {
    void boot()
  }, [])
  useEffect(() => {
    if (status !== 'ready') return
    const deadline = Date.parse((view?.data ?? emergency)!.expires)
    const timer = setTimeout(
      () => reset(),
      Math.max(0, Math.min(30 * 60_000, deadline - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [status, view, emergency])
  useEffect(() => {
    if (!view) return
    function pop() {
      const route = history.current()
      void load(route.page, route.query, route.caseRef, 'back')
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [history, view])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key === 'k' &&
        view &&
        !item &&
        !find &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        setError('')
        setFind(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [view, item, find])
  if (status === 'anonymous' || status === 'recovery')
    return <SignIn ready={() => void boot()} recover={status === 'recovery'} />
  if (status === 'failed' || status === 'checking')
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-5">
        <Brand />
        {status === 'failed' ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={boot}>Retry</button>
          </>
        ) : (
          <p>Checking access…</p>
        )}
      </main>
    )
  if (emergency)
    return (
      <>
        {error && <p role="alert">{error}</p>}
        <Emergency
          initial={emergency}
          refresh={boot}
          logout={() => void logout()}
          expiredSession={reset}
        />
      </>
    )
  if (!view) return null
  const { data, page, query, caseRef } = view
  const current = data.detail?.team.id
  const refresh = () => void load(page, query, caseRef, 'replace')
  function openSection(next: Page) {
    void load(next, section(next, query.days).query)
  }
  function navigate(next: Page, selected?: string, ref?: string) {
    if (next === 'Waitlist' || (next === 'Users' && !current && !selected)) return openSection(next)
    const teamId = ref ? selected : (selected ?? current)
    const selectedRef = ref ?? (teamId === current ? caseRef : undefined)
    void load(
      next,
      {
        teamId,
        days: query.days,
        ...(teamId && teamId === current && !selectedRef && { lookup: query.lookup }),
        ...(next === 'Audit Logs' ? { auditCase: selectedRef } : {}),
      },
      selectedRef,
    )
  }
  const desk: Desk = {
    data,
    choices: view.choices,
    query,
    caseRef,
    navigate,
    edit: view.edit,
    loading: busy,
    person: (userId, teamId, edit = false) => {
      const target: Query = teamId ? { teamId, lookup: userId } : { directory: { search: userId } }
      void load('Users', { days: query.days, ...target }, undefined, 'push', edit)
    },
    back: current ? (view.back ?? { label: 'Users', open: () => openSection('Users') }) : undefined,
    search: () => {
      setError('')
      setFind(true)
    },
    filter: (q) => {
      setNotice(undefined)
      void load(page, q, caseRef, 'replace')
    },
    review: (change) => {
      if (!busy) setItem({ ...change, caseRef: change.caseRef ?? caseRef })
    },
  }
  const pages = {
    Overview: <Overview desk={desk} />,
    Users: <Customers desk={desk} />,
    Waitlist: <Waitlist desk={desk} />,
    'Usage & credits': <Credits desk={desk} />,
    'Cloud Computers': <Computers desk={desk} />,
    Billing: <Billing desk={desk} />,
    Incidents: <Incidents desk={desk} />,
    'Audit Logs': <Audit desk={desk} />,
    Settings: <Settings desk={desk} recover={() => void logout(true)} />,
  }
  const scope = item && 'teamId' in item.command ? item.command.teamId : undefined
  const target = scope
    ? data.detail?.team.id === scope
      ? data.detail.controls
      : data.waitlist?.rows.find((row) => row.workspace?.teamId === scope)?.workspace
    : data.global
  return (
    <Layout
      desk={desk}
      page={page}
      selectPage={(next) => (isPeople(next) ? openSection(next) : navigate(next))}
      logout={() => void logout()}
      refresh={refresh}
      allTeams={() => openSection(page)}
      clearCase={() => void load(page, { days: query.days, teamId: current })}
    >
      {error && !find && <p role="alert">{error}</p>}
      {notice && (
        <div role="status" className="callout flex items-center gap-3">
          <div className="grow flex flex-wrap gap-x-4 gap-y-1 items-center min-w-0">
            <span className="break-anywhere">{notice.message}</span>
            {notice.invitation && (
              <button
                className="row-link"
                disabled={busy}
                onClick={() =>
                  void load('Waitlist', {
                    days: query.days,
                    waitlist: { search: notice.invitation, order: 'newest' },
                  })
                }
              >
                Track invitation
              </button>
            )}
          </div>
          <button className="icon" aria-label="Dismiss" onClick={() => setNotice(undefined)}>
            <Icon i={Cancel01Icon} size={16} />
          </button>
        </div>
      )}
      <div
        key={
          page +
          current +
          (query.lookup ?? '') +
          (caseRef ?? '') +
          data.global.revision +
          '-' +
          data.detail?.controls.revision
        }
        className="section-stack"
      >
        {pages[page]}
      </div>
      {find && (
        <Modal
          title="Find a user or case"
          close={() => {
            setFind(false)
            setError('')
          }}
          locked={busy}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const raw = String(new FormData(e.currentTarget).get('lookup')).trim()
              const isCase = /^(NG-[a-f0-9]{16}|OPS-\d+)$/i.test(raw)
              setNotice(undefined)
              const lookup = isCase ? raw.toUpperCase() : raw.toLowerCase()
              const ops = isCase && lookup.startsWith('OPS-')
              if (!isCase && (lookup.includes('@') || /^[a-f0-9]{24}$/.test(lookup))) {
                void load('Users', {
                  days: query.days,
                  directory: { search: lookup, order: 'newest' },
                })
                return
              }
              void load(ops ? 'Audit Logs' : isCase ? 'Incidents' : 'Users', {
                days: query.days,
                lookup,
                ...(ops ? { auditCase: lookup } : {}),
              })
            }}
          >
            <label>
              Exact email, account ID, team ID or reference
              <input
                data-focus
                required
                name="lookup"
                maxLength={254}
                placeholder="Email or NG-…"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button className="primary" disabled={busy}>
                {busy ? 'Looking up…' : 'Find record'}
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {item && target && (
        <Review
          item={item}
          environment={data.environment}
          revision={target.revision}
          close={() => setItem(undefined)}
          signOut={reset}
          done={(receipt) => {
            setItem(undefined)
            setNotice(
              receipt
                ? successMessage(item)
                : { message: 'Record refreshed. Review the current values before continuing.' },
            )
            if (page === 'Waitlist') window.scrollTo(0, 0)
            refresh()
          }}
        />
      )}
      {item && !target && scope && (
        <Modal title="Review the selected team first" close={() => setItem(undefined)}>
          <div className="padded">
            <button className="primary" onClick={() => navigate(page, scope)}>
              Open team
            </button>
          </div>
        </Modal>
      )}
    </Layout>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
