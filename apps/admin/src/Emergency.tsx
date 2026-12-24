import { useState } from 'react'
import { explain, expired, request } from './api'
import { Review, Services } from './Review'
import { Brand, Panel, teamName } from './ui'
import type { Access } from './api'
import type { Change } from './ui'
import type { FormEvent } from 'react'

export function Emergency({
  initial,
  logout,
  refresh,
  expiredSession,
}: {
  initial: Access
  logout: () => void
  refresh: () => void
  expiredSession: () => void
}) {
  const [access, setAccess] = useState(initial)
  const [teamId, setTeam] = useState('')
  const [item, setItem] = useState<Change>()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  async function lookup(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const team = event ? String(new FormData(event.currentTarget).get('team')) : teamId
    try {
      setError('')
      setAccess(await request<Access>('session', team ? { teamId: team } : {}))
      setTeam(team)
    } catch (err) {
      if (expired(err)) expiredSession()
      else setError(explain(err))
    }
  }
  return (
    <main className="max-w-3xl mx-auto p-5 space-y-6">
      <div className="flex justify-between">
        <Brand />
        <button onClick={logout}>Sign out</button>
      </div>
      <h1>Emergency stop</h1>
      <p>
        {access.environment} ·{' '}
        {access.stopOnly
          ? 'You signed in with stop-only access.'
          : 'Normal controls are unavailable.'}{' '}
        Stops are recorded independently. Changes that reopen access are disabled here.
      </p>
      {saved && <p role="status">Stop recorded. Refresh to verify the latest state.</p>}
      {error && <p role="alert">{error}</p>}
      <Panel title="Platform controls">
        <Services access={access} controls={access.global} review={setItem} stopOnly />
      </Panel>
      <Panel title="Stop a specific team">
        <form onSubmit={lookup} className="toolbar padded">
          <label>
            Exact team ID
            <input
              className="compact"
              name="team"
              pattern="[a-f0-9]{24}"
              required
              autoComplete="off"
            />
          </label>
          <button>Find team</button>
        </form>
        {access.team && (
          <Services
            access={access}
            teamId={teamId}
            controls={access.team}
            review={setItem}
            stopOnly
          />
        )}
      </Panel>
      <button onClick={refresh}>Refresh access</button>
      {item && (
        <Review
          item={item}
          environment={access.environment}
          revision={
            ('teamId' in item.command && item.command.teamId ? access.team : access.global)!
              .revision
          }
          close={() => setItem(undefined)}
          done={(result) => {
            setItem(undefined)
            setSaved(!!result)
            void lookup()
          }}
          signOut={expiredSession}
        />
      )}
      {teamId && <small>Selected {teamName(teamId)}</small>}
    </main>
  )
}
