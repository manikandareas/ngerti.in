import { useLayoutEffect, useRef } from 'react'

import { accountScoped } from '../../../app/accountStorage.ts'
import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage.ts'

import { revealVirtualRow } from './virtualRowNavigation.ts'

import type { RefObject } from 'react'

type Position = { id: string; offset: number; pixel: number } | null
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
          Number.isFinite(position.pixel))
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
    } else if (attempts <= 3 && !revealVirtualRow(el, anchor.id, 'start'))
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
) {
  const initial = useRef(rememberedChatPosition(key))
  const restored = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!ready || !el) return
    const anchor = restored.current ? null : initial.current
    restored.current = true
    let restoring = Boolean(anchor)
    let cancel = anchor
      ? restoreChatPosition(el, anchor, () => {
          restoring = false
        })
      : undefined
    const interrupt = () => {
      if (!restoring) return
      cancel?.()
      cancel = undefined
      restoring = false
    }
    let saveFrame = 0
    const saveNow = () => {
      if (restoring || el.clientHeight === 0) return
      const position = captureChatPosition(el)
      if (position !== undefined) rememberChatPosition(key, position)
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
    return () => {
      cancel?.()
      cancelAnimationFrame(saveFrame)
      saveNow()
      window.removeEventListener('pagehide', pageHide)
      el.removeEventListener('scroll', save)
      el.removeEventListener('wheel', interrupt)
      el.removeEventListener('touchstart', interrupt)
      el.removeEventListener('pointerdown', interrupt)
    }
  }, [key, ready, ref])
}
