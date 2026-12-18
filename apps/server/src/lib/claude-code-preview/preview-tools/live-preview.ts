import { getLocalActiveAgentRun } from '@/lib/agent/run-activity'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'

import { defaultDeviceToolDeps as deps } from './device-tool-deps'

import type { PreviewToolContext } from '../preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

type Picture = { image: string; host?: string }
type Source = {
  deviceId: string
  streamId: string
  views: Map<number, string>
  tab?: number
  purpose: 'browser' | 'cua'
  capture?: () => Promise<ToolResult | undefined>
  pending?: Promise<Picture | null>
  expires: number
  timer: ReturnType<typeof setTimeout>
}

// Never store images in run frames, logs, or the conversation. The client cannot
// supply a device, tab, script or capture target.
const sources = new Map<string, Source>()
const key = (team: string, user: string, session: string) => JSON.stringify([team, user, session])

function metadata(result: ToolResult) {
  for (const item of result.content) {
    if (item.type !== 'text') continue
    try {
      const value = JSON.parse(item.text) as { tab: number; url?: string }

      if (Number.isSafeInteger(value?.tab)) return value
    } catch {
      /* Plain text result. */
    }
  }
}

function picture(result?: ToolResult): Picture | null {
  if (!result || result.isError) return null
  const image = result.content.findLast((part) => part.type === 'image')

  if (
    !image ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType) ||
    image.data.length > 6_000_000
  )
    return null
  const url = metadata(result)?.url

  return {
    image: `data:${image.mimeType};base64,${image.data}`,
    host: url && URL.canParse(url) ? new URL(url).hostname : undefined,
  }
}

export function clearDevicePreview(ctx: PreviewToolContext) {
  const id = key(ctx.teamId, ctx.userId, ctx.sessionId)
  const source = sources.get(id)

  if (source && source.streamId === ctx.streamId) {
    clearTimeout(source.timer)
    sources.delete(id)
  }
}

export function observeDevice(
  ctx: PreviewToolContext,
  deviceId: string,
  purpose: Source['purpose'],
  args: Record<string, unknown>,
  result: ToolResult,
  screenshot: (tab: number) => Promise<ToolResult | undefined>,
  browserViews?: unknown,
) {
  if (
    !ctx.streamId ||
    ctx.sharedChannel ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId
  )
    return
  const id = key(ctx.teamId, ctx.userId, ctx.sessionId)

  if (purpose === 'browser' && args.action === 'tabs') return
  const old = sources.get(id)

  const views = new Map<number, string>()

  if (purpose === 'browser' && Array.isArray(browserViews)) {
    for (const row of browserViews as { tab?: unknown; view?: unknown }[]) {
      if (
        typeof row?.tab === 'number' &&
        Number.isSafeInteger(row.tab) &&
        typeof row.view === 'string' &&
        /^agent:[a-f0-9-]{36}$/.test(row.view)
      )
        views.set(row.tab, row.view)
    }
  }
  let tab = args.action === 'open' ? metadata(result)?.tab : args.tab

  if (result.isError && !views.has(Number(tab))) return
  if (old) {
    clearTimeout(old.timer)
    sources.delete(id)
  }
  if (args.action === 'fill') return
  if (args.action === 'close' && !result.isError) tab = Array.from(views.keys()).at(-1)
  if (purpose === 'browser' && (typeof tab !== 'number' || !Number.isSafeInteger(tab))) return
  const shot = purpose === 'cua' ? picture(result) : null

  if (purpose === 'cua' && !shot) return
  if (sources.size >= 24) return
  const source: Source = {
    views,
    tab: typeof tab === 'number' ? tab : undefined,
    streamId: ctx.streamId,
    deviceId,
    purpose,
    capture: purpose === 'browser' && typeof tab === 'number' ? () => screenshot(tab) : undefined,
    expires: 0,
    pending: shot ? Promise.resolve(shot) : undefined,
    timer: setTimeout(() => sources.delete(id), 90_000),
  }

  source.timer.unref()
  sources.set(id, source)
}

export async function previewSource(
  teamId: string,
  userId: string,
  sessionId: string,
  streamId: string,
) {
  const id = key(teamId, userId, sessionId)
  const source = sources.get(id)

  if (!source || source.streamId !== streamId) return null
  const run =
    getLocalActiveAgentRun(userId, sessionId) ??
    (await getActiveAgentRunForSession(userId, sessionId))

  if (run?.streamId !== streamId) return null
  const ctx = { teamId, userId, sessionId, streamId, locale: 'en' }
  const devices = await deps.devices(ctx, source.purpose)

  if (
    !devices.some((d) => d.deviceId === source.deviceId) ||
    (await deps.owner(ctx, source.deviceId, source.purpose)) !== userId ||
    !sources.has(id)
  )
    return null
  // The agent may have moved the pointer while the access checks were in flight.
  const latest = sources.get(id)

  return latest?.streamId === streamId &&
    latest.deviceId === source.deviceId &&
    latest.purpose === source.purpose
    ? latest
    : null
}

export async function livePicture(
  teamId: string,
  userId: string,
  sessionId: string,
  streamId: string,
) {
  const id = key(teamId, userId, sessionId)
  const source = await previewSource(teamId, userId, sessionId, streamId)

  if (!source) return null
  if (source.tab && source.views.has(source.tab)) {
    source.timer.refresh()

    return { kind: 'browser' as const, tab: source.tab, tabs: [...source.views.keys()] }
  }
  // Coalesce concurrent viewers. Never queue captures behind a slow device.
  if (source.capture && Date.now() >= source.expires) {
    source.expires = Infinity
    source.pending = source
      .capture()
      .then(picture)
      .finally(() => {
        source.expires = Date.now() + 400
      })
  }
  const frame = await source.pending

  if (!frame || sources.get(id) !== source) return null
  const current =
    getLocalActiveAgentRun(userId, sessionId) ??
    (await getActiveAgentRunForSession(userId, sessionId))

  return current?.streamId === streamId ? { ...frame, kind: source.purpose } : null
}
