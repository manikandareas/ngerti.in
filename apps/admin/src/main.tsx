import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { expired, explain, request, RequestError } from './api'
import { Customers } from './Customers'
import { Emergency } from './Emergency'
import { Billing, Credits } from './Funding'
import { Layout } from './Layout'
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
type Snapshot = {
  data: Dashboard
  choices: Desk['choices']
  page: Page
  query: Query
  caseRef?: string
}
const initial: Query = { days: 14 }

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
  const [notice, setNotice] = useState('')
  const version = useRef(0)

  function reset(recover = false) {
    ++version.current
    setView(undefined)
    setEmergency(undefined)
    setFind(false)
    setItem(undefined)
    setError('')
    setNotice('')
    setBusy(false)
    setStatus(recover ? 'recovery' : 'anonymous')
  }
  async function load(page: Page, query: Query, ref?: string) {
    const id = ++version.current
    setBusy(true)
    setError('')
    try {
      const data = await request<Dashboard>(
        'dashboard',
        ref?.startsWith('NG-') ? { ...query, lookup: ref } : query,
      )
      if (id !== version.current) return
      const teamId = data.detail?.team.id
      const caseRef = data.matchedRef ?? ref
      const saved = { ...query, teamId, ...(teamId || caseRef ? { lookup: undefined } : {}) }
      // Only the navigation labels survive a team switch. The API returns
      // fresh details, cases and history for the selected organization only.
      const choices = data.teams.map(({ id, label }) => ({ id, label }))
      if (teamId && view) {
        for (const t of view.choices) if (t.id !== teamId && choices.length < 51) choices.push(t)
      }
      setView({ data, choices, query: saved, caseRef, page })
      setEmergency(undefined)
      setFind(false)
      setStatus('ready')
      if (page !== view?.page || teamId !== view.data.detail?.team.id) window.scrollTo(0, 0)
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
      await load('Overview', initial)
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
  const refresh = () => void load(page, query, caseRef)
  function navigate(next: Page, selected?: string, ref?: string) {
    setNotice('')
    setItem(undefined)
    if (next === 'Waitlist') {
      void load(next, { days: query.days, waitlist: {} })
      return
    }
    const teamId = ref ? selected : (selected ?? current)
    const selectedRef = ref ?? (teamId === current ? caseRef : undefined)
    void load(
      next,
      { teamId, days: query.days, ...(next === 'Audit Logs' ? { auditCase: selectedRef } : {}) },
      selectedRef,
    )
  }
  const desk: Desk = {
    data,
    choices: view.choices,
    query,
    caseRef,
    navigate,
    search: () => {
      setError('')
      setFind(true)
    },
    filter: (q) => void load(page, q, caseRef),
    review: (change) => {
      if (!busy) setItem({ ...change, caseRef: change.caseRef ?? caseRef })
    },
  }
  const pages = {
    Overview: <Overview desk={desk} />,
    Customers: <Customers desk={desk} />,
    Waitlist: <Waitlist desk={desk} />,
    'AI & Credits': <Credits desk={desk} />,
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
      loading={busy}
      logout={() => void logout()}
      refresh={refresh}
      allTeams={() => void load(page, { days: query.days })}
      clearCase={() => void load(page, { days: query.days, teamId: current })}
    >
      {error && !find && <p role="alert">{error}</p>}
      {notice && (
        <div role="status" className="callout flex justify-between items-center gap-3">
          {notice}
          <button className="icon" aria-label="Dismiss" onClick={() => setNotice('')}>
            <Icon i={Cancel01Icon} size={16} />
          </button>
        </div>
      )}
      <div
        key={
          page +
          current +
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
          title="Find a customer or case"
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
              setNotice('')
              const lookup = isCase ? raw.toUpperCase() : raw.toLowerCase()
              const ops = isCase && lookup.startsWith('OPS-')
              void load(ops ? 'Audit Logs' : isCase ? 'Incidents' : 'Customers', {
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
                ? item.title + ' · Recorded.'
                : 'Record refreshed. Review the current values before continuing.',
            )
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
