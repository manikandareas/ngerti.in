import { useEffect, useRef, useState } from 'react'

import { t } from '../../i18n'
import { plainLogMessage } from '../../lib/logView'
import { request, withQuery } from '../../workspace-request'
import { workspaceRuntimeStreams as streams, detachTerminal } from '../../workspace-runtime-streams'
import { toast } from '../ui/toast'

import type { WorkspaceBinding } from '../../lib/projectWorkspace'

type Term = {
  id: string
  projectRevision?: number
  output?: string
  servers?: string[]
  title: string
  shell?: string
  reconnect?: boolean
  state?: 'expired' | 'busy' | 'connected' | 'detached'
  actionId?: string
  repository?: string
  exit?: number
}
const sessions = new Map<string, Term[]>()

export function useCodeTerminals(
  scope: string,
  teamId: string,
  sessionId: string,
  binding: WorkspaceBinding,
) {
  const [shell, setShell] = useState('sh')
  const [looking, lookup] = useState(false)
  const [terms, setTerms] = useState<Term[]>(() => sessions.get(scope) ?? [])
  const [selected, setSelected] = useState<string | undefined>(terms.at(-1)?.id)
  const [open, show] = useState(false)
  const [split, setSplit] = useState<string>()
  const [stacked, setStacked] = useState(false)
  const update = (next: Term[]) => {
    sessions.delete(scope)
    if (next.length) sessions.set(scope, next)
    // Cold views can still discover detached PTYs on their host.
    if (sessions.size > 32) sessions.delete(sessions.keys().next().value!)
    setTerms(next)
  }
  const tails = useRef(new Map<string, string>())

  useEffect(
    () =>
      streams.onLocalTerminalEvent((event) => {
        if (event.type === 'replayed') return
        const rows = sessions.get(scope)

        if (!rows?.some((row) => row.id === event.id)) return
        if (event.type === 'data') {
          // Recognize only explicit, loopback HTTP origins printed by this process.
          // Never probe a port or open a URL without a user action.
          const output = (tails.current.get(event.id) ?? '') + event.data

          tails.current.set(event.id, output.slice(-140))
          const urls = [
            ...plainLogMessage(output).matchAll(
              /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d{1,5})(?=[/?#\s]|$)/gi,
            ),
          ]
            .filter((match) => Number(match[1]) > 0 && Number(match[1]) < 65536)
            .map((match) => match[0].replace('0.0.0.0', '127.0.0.1'))
          const current = rows.find((row) => row.id === event.id)!

          if (urls.some((url) => !current.servers?.includes(url))) {
            const servers = Array.from(new Set([...(current.servers ?? []), ...urls])).slice(-5)

            update(rows.map((row) => (row === current ? { ...row, servers } : row)))
          }

          return
        }
        const output =
          event.type === 'exit' && event.output
            ? plainLogMessage(event.output).replaceAll('\r', '')
            : undefined

        if (event.type === 'exit' || event.type === 'expired') tails.current.delete(event.id)
        update(
          rows.map((row) =>
            row.id !== event.id
              ? row
              : event.type === 'exit'
                ? { ...row, exit: event.code, output }
                : {
                    ...row,
                    state: event.type,
                    reconnect: row.reconnect || event.type === 'connected' || event.type === 'busy',
                  },
          ),
        )
      }),
    [scope],
  )
  useEffect(
    () => () => {
      for (const term of sessions.get(scope) ?? [])
        if (term.state === 'connected') detachTerminal(term.id)
    },
    [scope],
  )
  const add = (
    actionId?: string,
    repository?: string,
    drawer = true,
    action?: { name: string; revision: number },
  ) => {
    if (terms.length >= 8) {
      toast.error(t('Close a terminal before opening another.'))

      return
    }
    let number = 1

    while (terms.some((row) => row.title === `${t('Terminal')} ${String(number)}`)) number++
    const term = {
      id: crypto.randomUUID(),
      shell: action ? 'sh' : shell,
      title: action?.name ?? `${t('Terminal')} ${String(number)}`,
      actionId,
      repository,
      projectRevision: action?.revision,
    }

    update([...terms, term])
    setSelected(term.id)
    show(drawer)

    return term.id
  }
  const close = async (ids: string[]) => {
    if (
      terms.some(
        (term) => ids.includes(term.id) && term.state === 'busy' && term.exit === undefined,
      )
    )
      throw new Error(t('Detach the other window before closing this shell.'))
    for (const id of ids) {
      const term = terms.find((row) => row.id === id)

      if (!term || term.exit !== undefined || term.state === 'expired') continue
      if (term.reconnect && term.state === 'detached') {
        await streams.localTerminalStart(id, 80, 24, {
          teamId,
          sessionId,
          expectedWorkspace: binding,
          repository: term.repository,
          actionId: term.actionId,
          projectWorkspace: true,
          persistent: true,
          reconnect: true,
          shell: term.shell,
        })
      }
      await streams.localTerminalClose(id)
    }
    for (const id of ids) tails.current.delete(id)
    const keep = (sessions.get(scope) ?? terms).filter((term) => !ids.includes(term.id))

    update(keep)
    if (selected && ids.includes(selected)) {
      setSelected(keep.find((row) => row.id === split)?.id ?? keep.at(-1)?.id)
      setSplit(undefined)
    } else if (split && ids.includes(split)) setSplit(undefined)
    if (!keep.length) show(false)
  }
  const toggle = async () => {
    if (looking) return
    if (terms.length) {
      show(!open)

      return
    }
    lookup(true)
    try {
      const list = await request<
        { id: string; shell?: string; repository?: string; actionId?: string }[]
      >(
        withQuery(
          `/agent/conversations/${encodeURIComponent(sessionId)}/project-workspace/terminals`,
          { teamId },
        ),
        'GET',
      )

      if (sessions.get(scope)?.length) return
      if (list.length) {
        const restored = list.map((row, i) => ({
          id: row.id,
          shell: row.shell,
          actionId: row.actionId,
          repository: row.repository,
          reconnect: true,
          state: 'detached' as const,
          title: `${t('Terminal')} ${String(i + 1)}`,
        }))

        update(restored)
        setSelected(restored[restored.length - 1].id)
        show(true)
      } else add()
    } catch (error) {
      toast.apiError(t('Could not open terminal'), error)
    } finally {
      lookup(false)
    }
  }
  const rename = (id: string, title: string) => {
    if (title.trim())
      update(
        (sessions.get(scope) ?? terms).map((item) =>
          item.id === id ? { ...item, title: title.trim().slice(0, 80) } : item,
        ),
      )
  }

  return {
    terms,
    selected,
    setSelected,
    open,
    show,
    split,
    setSplit,
    stacked,
    setStacked,
    add,
    close,
    toggle,
    rename,
    shell,
    setShell,
    looking,
  }
}
