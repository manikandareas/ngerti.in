import { servers } from '../api/servers'

import { alertData, matches } from './payload'

import type { PushData, PushScope } from './payload'
import type { Server } from '../api/servers'
import type { Href } from 'expo-router'

export function scopeOf(server: Server): PushScope {
  return { server: server.origin, accountId: server.user.id, teamId: server.teamId }
}

export function serverFor(scope: PushScope) {
  return servers
    .list()
    .find((server) => matches(scope, scopeOf(server)) && servers.signedIn(server.id))
}

export function readPush(content: unknown): PushData | null {
  const data = alertData(content)

  return data && serverFor(data) ? data : null
}

export function destination(data: PushData, action?: string): Href {
  if (data.decision) {
    const { kind, id } = data.decision

    const unlock = action === 'approve' ? '&unlock=1' : ''

    return `/deck?key=${kind}:${encodeURIComponent(id)}${unlock}`
  }

  return `/chat/${encodeURIComponent(data.sessionId)}${action === 'open-reply' ? '?compose=1' : ''}`
}

/** Check again at tap time. A snack can outlive the originating session. */
export function openPush(data: PushData, visit: (href: Href) => void, action?: string) {
  const server = serverFor(data)

  if (!server) return false
  servers.activate(server.id)
  visit(destination(data, action))

  return true
}
