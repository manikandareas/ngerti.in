// A conversation's own desktop on its Box, streamed to the conversation's owner:
// the client's WebSocket carries RFB bytes as base64 text frames, which the
// device tunnel relays to the host's VNC server for that display: a Box's Xvnc,
// or a Mac's own screen from the bundle's mac-screen-host (see the host's
// mac-screen.ts and vnc-stream.ts). The first frame
// tells the host the session, the display and the viewer; the host connects
// only if that display's lock is the session's. The viewer only watches until a
// control frame hands the desktop to them: this route drops their input
// messages until then, whatever their client does, and on a Box the host turns
// the frame into the lock that pauses the agent's input tools on that display.
// The stream closing hands it back. Links carry ids only: the route is the
// authorization, and it admits only the conversation's owner. That does not
// isolate desktops on a shared Box: every session there runs as one Unix user
// against an X server and VNC without authentication, so any agent on the Box
// can reach another session's display. The team accepts this until each
// session gets its own Unix user (see the host's desktop-session.mjs). A Mac
// asks for no account: it shows its screen only to the Ngertiin process that
// started its host, and that process streams it only to the account signed in
// on the Mac.

import { getReadableConversation } from '@/lib/agent/db'
import { allows, deviceAccess } from '@/lib/agent/devices/box-access'
import { localRuntimeId, parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { openLocalDesktop } from '@/lib/agent/devices/local-runtime/instances'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { requireRuntimeInstance } from './runtime-catalog'
import type { LocalRuntimeRef } from '@/lib/agent/devices/local-runtime/address'

import type { RuntimeDesktopTarget } from './runtime-desktop-events'

const notFound = () => new AppError(404, 'not_found', 'Conversation desktop not found')

/**
 * Whose desktop: a conversation's, by its session id, or a computer's own,
 * opened from its runtime without a conversation.
 */
export type DesktopOwner = string | { runtimeId: string }

/** The host's status rejects a longer session id (protocol.ts), which would drop the whole report. */
const MAX_SESSION_ID = 128

/**
 * The lock id a computer's own desktop goes by. It names the computer, not the
 * agent, so every agent on one Mac or Box opens the same desktop (a Mac has one
 * screen). No conversation id has this prefix, so the lock is never a session's.
 */
export function runtimeDesktopSessionId({ userId, deviceId }: LocalRuntimeRef): string {
  return `runtime:${localRuntimeId({ userId, deviceId, provider: 'claude-code' })}`
}

/** The computer's desktops as its host reports them; none where it has no pool. */
async function desktopHost(
  ref: LocalRuntimeRef,
  sessionId: string,
  presence: ReturnType<typeof runtimePresenceStore>,
) {
  if (sessionId.length > MAX_SESSION_ID) throw notFound()
  const status = (await presence.get(ref.userId, ref.deviceId))?.status

  return {
    ref,
    sessionId,
    desktops: status?.desktops,
    canOpen: status?.desktopOpen === true,
    inputLease: status?.desktopInputLease === true,
  }
}

/** The conversation's Box for its owner, or a computer for the person it belongs to. */
async function ownedDesktopHost(
  teamId: string,
  userId: string,
  owner: DesktopOwner,
  presence: ReturnType<typeof runtimePresenceStore>,
) {
  if (typeof owner !== 'string') {
    const ref = parseLocalRuntimeId(owner.runtimeId)

    if (!ref) throw notFound()
    // The computer itself, with or without an agent on it.
    const device = await getAgentDevice(ref.userId, ref.deviceId)

    // Someone's own computer opens only for them. A Box opens only in its own team, for
    // whoever manages it there, as its desktop always did; its other members open theirs
    // through a conversation.
    if (
      !device ||
      !(device.box ? allows(deviceAccess(device, userId, teamId), 'manage') : ref.userId === userId)
    )
      throw notFound()

    return desktopHost(ref, runtimeDesktopSessionId(ref), presence)
  }
  const conversation = await getReadableConversation(owner, userId, teamId)

  if (!conversation?.runtimeId || conversation.userId !== userId || conversation.teamId !== teamId)
    throw notFound()
  const ref = parseLocalRuntimeId(conversation.runtimeId)

  if (!ref) throw notFound()
  // The same access the runtime terminal requires; a local runtime admits only its owner.
  await requireRuntimeInstance(teamId, conversation.runtimeId, userId)

  return desktopHost(ref, owner, presence)
}

/** The owner, for a display the host reports as held by this conversation or computer. */
export async function runtimeDesktopTarget(
  teamId: string,
  userId: string,
  owner: DesktopOwner,
  displayParam: string,
  presence = runtimePresenceStore(),
): Promise<RuntimeDesktopTarget> {
  const display = Number(displayParam)
  const {
    ref,
    sessionId,
    desktops = [],
    inputLease,
  } = await ownedDesktopHost(teamId, userId, owner, presence)

  if (!desktops.some((desktop) => desktop.display === display && desktop.sessionId === sessionId))
    throw notFound()

  return {
    userId: ref.userId,
    deviceId: ref.deviceId,
    teamId,
    sessionId,
    display,
    viewer: userId,
    ...(inputLease && { inputLease: true as const }),
  }
}

// Always ask the host. The display's process can exit before its lock expires.
export async function openRuntimeDesktop(
  teamId: string,
  userId: string,
  owner: DesktopOwner,
  deps: { presence?: ReturnType<typeof runtimePresenceStore>; open?: typeof openLocalDesktop } = {},
): Promise<{ display: number }> {
  const { ref, sessionId, canOpen } = await ownedDesktopHost(
    teamId,
    userId,
    owner,
    deps.presence ?? runtimePresenceStore(),
  )

  // Only a host whose bundle opens desktops on request says so.
  if (!canOpen) throw notFound()
  // Always the host, even for a display it reports held: its desktop may have
  // exited since (a Mac's screen host leaves a minute after its last viewer,
  // while the lock stays for three), and opening brings it back.
  const target = { userId: ref.userId, actorId: userId, deviceId: ref.deviceId, teamId }

  return { display: await (deps.open ?? openLocalDesktop)(target, sessionId) }
}

export { runtimeDesktopEvents } from './runtime-desktop-events'
export type { RuntimeDesktopTarget } from './runtime-desktop-events'
