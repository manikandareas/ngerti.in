import { useLayoutEffect, useRef } from 'react'

import { accountScoped } from '../../../app/accountStorage.ts'
import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage.ts'

import { revealVirtualRow } from './virtualRowNavigation.ts'

import type { RefObject } from 'react'

type Position = { id: string; offset: number; pixel: number; base?: number } | null
type EarlierHistory = {
  base?: number
  loading?: boolean
  load?: () => void
  messages: readonly { id: string }[]
}
const positions = new Map<string, Position>()
const ROWS = '[data-post-id], [data-message-id]'
const MAX_POSITIONS = 100
const STORAGE_KEY = 'ngertiin.chatPositions.v1'
const TTL_MS = 7 * 24 * 60 * 60_000
let loadedKey: string | null = null
let diskPaused = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

function loadPositions() {
  const key = accountScoped(STORAGE_KEY)

  if (key === loadedKey) return
  positions.clear()
  loadedKey = key
  if (key === STORAGE_KEY) return // No unauthenticated or unscoped disk cache.
  try {
    const raw = readLocalStorage(key)

    if (!raw || raw.length > 64_000) return
    const stored = JSON.parse(raw)

    if (Date.now() - stored.at > TTL_MS || !Array.isArray(stored.entries)) return
    for (const [id, position] of stored.entries.slice(-MAX_POSITIONS)) {
      if (typeof id !== 'string' || id.length > 500) continue
      if (
        position === null ||
        (typeof position?.id === 'string' &&
          position.id.length <= 256 &&
          Number.isFinite(position.offset) &&
          Number.isFinite(position.pixel) &&
          (position.base === undefined ||
            (Number.isSafeInteger(position.base) && position.base >= 0)))
      )
        positions.set(id, position)
    }
  } catch {
    // Invalid or unavailable storage must never block chat.
  }
}

function flushPositions() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  const key = accountScoped(STORAGE_KEY)

  if (!diskPaused && key !== STORAGE_KEY && key === loadedKey) {
    writeLocalStorage(key, JSON.stringify({ at: Date.now(), entries: [...positions] }))
  }
}

export function clearChatPositions() {
  diskPaused = true
  clearTimeout(saveTimer)
  saveTimer = undefined
  positions.clear()
  const key = accountScoped(STORAGE_KEY)

  if (key !== STORAGE_KEY) writeLocalStorage(key, '')
}

export function resumeChatPositions() {
  diskPaused = false
}

export function rememberChatPosition(key: string, position: Position) {
  if (key.length > 500 || (position && (!position.id || position.id.length > 256))) return
  loadPositions()
  positions.delete(key)
  positions.set(key, position)
  if (positions.size > MAX_POSITIONS) positions.delete(positions.keys().next().value!)
  if (!diskPaused && !saveTimer && loadedKey !== STORAGE_KEY)
    saveTimer = setTimeout(flushPositions, 1000)
}

export function rememberedChatPosition(key: string) {
  loadPositions()

  return positions.get(key) ?? null
}

export function captureChatPosition(el: HTMLElement): Position | undefined {
  if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) return null
  const viewport = el.getBoundingClientRect()
  const top = viewport.top

  for (const row of el.querySelectorAll<HTMLElement>(ROWS)) {
    const rect = row.getBoundingClientRect()
    const id = row.dataset.postId ?? row.dataset.messageId

    if (id && rect.height > 0 && rect.bottom > top && rect.top < viewport.bottom)
      return { id, offset: rect.top - top, pixel: el.scrollTop }
  }

  return undefined
}

/** Restore the logical row after measuring, not a stale absolute pixel offset. */
export function restoreChatPosition(
  el: HTMLElement,
  anchor: NonNullable<Position>,
  onFinish?: () => void,
) {
  let frame = 0
  let attempts = 0
  let settled = 0
  const selector = `[data-post-id="${CSS.escape(anchor.id)}"], [data-message-id="${CSS.escape(anchor.id)}"]`
  const align = () => {
    attempts++
    const row = el.querySelector<HTMLElement>(selector)

    if (row) {
      const delta = row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset

      if (Math.abs(delta) < 1) settled++
      else {
        settled = 0
        el.scrollTop += delta
      }
    } else if (attempts <= 3 && !revealVirtualRow(el, anchor.id, 'start', true))
      el.scrollTop = anchor.pixel
    if (attempts < 12 && settled < 2) frame = requestAnimationFrame(align)
    else onFinish?.()
  }

  frame = requestAnimationFrame(align)

  return () => cancelAnimationFrame(frame)
}

/** The scroll memory is independent of the mounted DOM and bounded by identity. */
export function useChatScrollMemory(
  ref: RefObject<HTMLDivElement | null>,
  key: string,
  ready: boolean,
  history?: EarlierHistory,
) {
  const completed = useRef<string | undefined>(undefined)
  const requested = useRef<{ key: string; base: number } | undefined>(undefined)
  const restoring = useRef(false)
  const page = useRef(history)
  const base = history?.base ?? 0
  const loading = Boolean(history?.loading)

  useLayoutEffect(() => {
    page.current = history
  })
  useLayoutEffect(() => {
    const el = ref.current

    if (!ready || !el) return
    const anchor = completed.current === key ? null : rememberedChatPosition(key)
    let cancel: (() => void) | undefined
    const finish = () => {
      completed.current = key
      restoring.current = false
    }

    if (anchor) {
      restoring.current = true
      const history = page.current
      const missing =
        history?.load &&
        anchor.base !== undefined &&
        base > anchor.base &&
        !history.messages.some((row) => row.id === anchor.id)
      const attempted = requested.current?.key === key && requested.current.base === base

      // The first response contains only the tail. Walk back only as far as
      // the saved window and never retry a failed page in a render loop.
      if (missing && !loading && !attempted) {
        const frame = requestAnimationFrame(() => {
          requested.current = { key, base }
          page.current?.load?.()
        })

        cancel = () => cancelAnimationFrame(frame)
      } else if (!missing || !loading) {
        cancel = restoreChatPosition(el, anchor, finish)
      }
    } else finish()
    const interrupt = () => {
      if (!restoring.current) return
      cancel?.()
      cancel = undefined
      finish()
    }
    const historyEnabled = !!page.current
    let saveFrame = 0
    const saveNow = () => {
      if (restoring.current || el.clientHeight === 0) return
      const position = captureChatPosition(el)

      if (position !== undefined)
        rememberChatPosition(key, position && historyEnabled ? { ...position, base } : position)
    }
    const save = () => {
      cancelAnimationFrame(saveFrame)
      // Virtual rows are committed in response to the same scroll event.
      saveFrame = requestAnimationFrame(() => {
        saveFrame = requestAnimationFrame(saveNow)
      })
    }
    const pageHide = () => {
      saveNow()
      flushPositions()
    }

    window.addEventListener('pagehide', pageHide)
    el.addEventListener('scroll', save, { passive: true })
    el.addEventListener('wheel', interrupt, { passive: true })
    el.addEventListener('touchstart', interrupt, { passive: true })
    el.addEventListener('pointerdown', interrupt, { passive: true })
    el.addEventListener('keydown', interrupt)

    return () => {
      cancel?.()
      cancelAnimationFrame(saveFrame)
      saveNow()
      window.removeEventListener('pagehide', pageHide)
      el.removeEventListener('scroll', save)
      el.removeEventListener('wheel', interrupt)
      el.removeEventListener('touchstart', interrupt)
      el.removeEventListener('pointerdown', interrupt)
      el.removeEventListener('keydown', interrupt)
    }
  }, [key, ready, ref, base, loading])

  return restoring
}
