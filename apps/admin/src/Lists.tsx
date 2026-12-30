import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUpDownIcon,
  Cancel01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import { count, Icon } from './ui'
import type { Desk } from './ui'
import type { Query } from './api'
import type { ReactNode } from 'react'

const palette = ['peach', 'mint', 'lilac', 'sky', 'sand', 'rose', 'sage']
export function Avatar({ name, seed = name }: { name: string; seed?: string }) {
  const index = Array.from(seed).reduce((n, c) => n + c.charCodeAt(0), 0) % palette.length
  const letters = name
    .split('@')[0]!
    .split(/[._+\-]/)
    .filter(Boolean)
  return (
    <span aria-hidden="true" className={'avatar ' + palette[index]}>
      {(letters[0]?.[0] ?? '?').toUpperCase()}
      {letters[1]?.[0]?.toUpperCase()}
    </span>
  )
}

type Stage<K extends string> = { label: string; value: K | 'all'; count: number }
export function Stages<K extends string>({
  stages,
  value,
  change,
}: {
  stages: Stage<K>[]
  value?: K
  change: (value?: K) => void
}) {
  return (
    <>
      <div className="stages" role="group" aria-label="Filter by status">
        {stages.map((s) => (
          <button
            key={s.value}
            aria-pressed={(value ?? 'all') === s.value}
            onClick={() => change(s.value === 'all' ? undefined : s.value)}
          >
            {s.label} <span>{count(s.count)}</span>
          </button>
        ))}
      </div>
      <select
        className="compact stage-select"
        aria-label="Filter by status"
        value={value ?? 'all'}
        onChange={(e) => change(e.target.value === 'all' ? undefined : (e.target.value as K))}
      >
        {stages.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label} ({count(s.count)})
          </option>
        ))}
      </select>
    </>
  )
}

type ListQuery = NonNullable<Query['waitlist'] | Query['directory']>
type Update = Pick<ListQuery, 'search' | 'order' | 'page'>
export function ListTools({ desk }: { desk: Desk }) {
  const { query, filter } = desk
  const waiting = !!query.waitlist
  const selected = query.waitlist ?? query.directory!
  const [search, setSearch] = useState(selected.search ?? '')
  const [error, setError] = useState('')
  const lastSubmitted = useRef(selected.search)
  useEffect(() => {
    if (lastSubmitted.current !== selected.search) {
      setSearch(selected.search ?? '')
      setError('')
      lastSubmitted.current = selected.search
    }
  }, [selected.search])
  const ref = useRef<HTMLInputElement>(null)
  function change(update: Update) {
    if ('search' in update) lastSubmitted.current = update.search
    const next = { page: 1, ...update }
    filter(
      query.waitlist
        ? { ...query, waitlist: { ...query.waitlist, ...next } }
        : { ...query, directory: { ...query.directory, ...next } },
    )
  }
  const term = search.toLowerCase().trim() || undefined
  function submit() {
    if (!waiting && term && !/^(?:[a-f0-9]{24}|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(term)) {
      setError('Enter a complete email address, user ID or team ID.')
      return
    }
    setError('')
    change({ search: term })
  }
  useEffect(() => {
    if (
      !waiting ||
      term === selected.search ||
      desk.loading ||
      lastSubmitted.current !== selected.search
    )
      return
    const timer = setTimeout(submit, 300)
    return () => clearTimeout(timer)
  }, [term, selected, desk.loading, waiting])
  function clear() {
    setError('')
    setSearch('')
    change({ search: undefined })
    ref.current?.focus()
  }
  const placeholder = waiting ? 'Search by email' : 'Exact email, user ID or team ID'
  return (
    <>
      <div className="list-tools">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          role="search"
          className="flex items-center gap-2"
        >
          <div className="search-input">
            <Icon i={Search01Icon} size={17} />
            <input
              type="search"
              maxLength={254}
              ref={ref}
              spellCheck={false}
              autoComplete="off"
              aria-label={placeholder}
              placeholder={placeholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setError('')
                if (!e.target.value && selected.search) change({ search: undefined })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') clear()
              }}
            />
            {search && (
              <button type="button" aria-label="Clear search" className="icon" onClick={clear}>
                <Icon i={Cancel01Icon} size={15} />
              </button>
            )}
          </div>
          {!waiting && <button disabled={desk.loading}>Search</button>}
        </form>
        <label className="sort-by">
          <Icon i={ArrowUpDownIcon} size={16} />
          <select
            className="compact"
            value={selected.order ?? 'newest'}
            aria-label="Sort by sign-up date"
            onChange={(e) => change({ order: e.target.value as 'newest' | 'oldest' })}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="col-span-full">
          {error}
        </p>
      )}
    </>
  )
}

export function ListResults({
  desk,
  children,
  empty,
}: {
  desk: Desk
  children: ReactNode
  empty: string
}) {
  const { query, filter, data, loading } = desk
  const { page, pageSize, rows } = (data.waitlist ?? data.directory)!
  const total = data.waitlist
    ? data.waitlist.counts[query.waitlist?.stage ?? 'all']
    : data.directory!.counts[query.directory?.stage ?? 'all']
  const go = (page: number) => {
    filter(
      query.waitlist
        ? { ...query, waitlist: { ...query.waitlist, page } }
        : { ...query, directory: { ...query.directory, page } },
    )
  }
  const offset = (page - 1) * pageSize
  const selected = query.waitlist ?? query.directory!
  if (!rows.length)
    return (
      <section className="panel list-empty">
        <Icon i={Search01Icon} size={24} />
        <h2>{selected.search ? 'No matches found' : empty}</h2>
        {(selected.search || selected.stage) && (
          <button
            onClick={() =>
              filter(
                query.waitlist
                  ? { days: query.days, waitlist: { order: selected.order } }
                  : { days: query.days, directory: { order: selected.order } },
              )
            }
          >
            Clear filters
          </button>
        )}
      </section>
    )
  return (
    <div className="panel list-results">
      {children}
      <footer className="pagination">
        <span aria-live="polite">
          {total > pageSize && count(offset + 1) + '–' + count(offset + rows.length) + ' of '}
          {count(total)} {query.waitlist ? 'application' : 'record'}
          {total === 1 ? '' : 's'}
        </span>
        {total > pageSize && (
          <div className="flex items-center gap-2">
            <button
              aria-label="Previous page"
              disabled={loading || page === 1}
              onClick={() => go(page - 1)}
            >
              <Icon i={ArrowLeft01Icon} size={16} />
              <span>Previous</span>
            </button>
            <button
              aria-label="Next page"
              disabled={loading || page * pageSize >= total}
              onClick={() => go(page + 1)}
            >
              <span>Next</span>
              <Icon i={ArrowRight01Icon} size={16} />
            </button>
          </div>
        )}
      </footer>
    </div>
  )
}
