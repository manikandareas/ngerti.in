import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { dispatchCall, reserveCall } from '@/lib/metering/calls'
import { claimedHold, closeHold, settleCall } from '@/lib/metering/holds'
import { activeRun } from '@/lib/metering/runs'
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { readManagedStream } from './receipt'
import { managedRequest } from './request'
import { managedLease } from './turn'

import type { LlmProxyTokenClaims } from '@/lib/agent/providers/llm-proxy-token'
import type { Claim } from '@/lib/metering/holds'
import type { Lease } from '@/lib/metering/runs'

const pending = () =>
  new AppError(409, 'usage_pending', 'Model usage could not be confirmed. Check Plan and usage.')
const unavailable = () => new AppError(503, 'managed_ai_unavailable', 'Managed AI is unavailable.')
const encoder = new TextEncoder()

export type FixtureTransport = (body: string, signal: AbortSignal) => Promise<Response> | Response

async function dispatch(body: string, signal: AbortSignal, fixture?: FixtureTransport) {
  if (config.cloud.fixtures) {
    if (!fixture) throw unavailable()

    return fixture(body, signal)
  }
  const profile = config.cloud.aiProvider

  if (!profile) throw unavailable()

  return pinnedFetch(`${profile.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: `Bearer ${profile.getApiKey()}`,
    },
    signal,
    body,
  })
}

async function releaseUnsent(claim: Claim) {
  await cloudTransaction(async (tx) => {
    const hold = await claimedHold(tx, claim)

    if (hold.state === 'reserved') await closeHold(tx, hold, { kind: 'released' })
  })
}

function streamReceipt(
  body: ReadableStream<Uint8Array>,
  claim: Claim,
  limits: { input: number; output: number; model: string },
  {
    signal,
    cancel,
    cleanup,
  }: { signal: AbortSignal; cancel: AbortController; cleanup: () => void },
) {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (frame: unknown) => {
        signal.throwIfAborted()
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`))
      }
      let settled = false

      try {
        const { terminal, usageChunk, receipt } = await readManagedStream(
          body,
          limits,
          signal,
          send,
        )

        await settleCall(claim, receipt)
        settled = true
        send(terminal)
        if (usageChunk) send(usageChunk)
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      } catch {
        // Never expose supplier error data, headers or an uncommitted finish.
        if (!settled) {
          await settleCall(claim).catch(() => {
            // The sweeper owns abandoned dispatches if the database is offline.
          })
        }
        controller.error(pending())
      } finally {
        cleanup()
      }
    },
    cancel() {
      cancel.abort()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

function watchRun(lease: Lease, cancel: AbortController) {
  let checking = false
  const timer = setInterval(() => {
    if (checking || cancel.signal.aborted) return
    checking = true
    void cloudTransaction((tx) => activeRun(tx, lease))
      .catch(() => {
        cancel.abort()
      })
      .finally(() => {
        checking = false
      })
  }, 3000)

  return () => {
    clearInterval(timer)
    cancel.abort()
  }
}

function requireManagedRoute(request: Request, fixture?: FixtureTransport) {
  const url = new URL(request.url)
  const path = '/managed/custom-openai/chat/completions'

  if (
    request.method !== 'POST' ||
    url.search ||
    (url.pathname !== path && url.pathname !== `/internal/llm-proxy${path}`)
  )
    throw new AppError(404, 'not_found', 'Managed model path unavailable.')
  if (!config.cloud.managedAI || !config.cloud.aiProvider || (config.cloud.fixtures && !fixture))
    throw unavailable()
}

export async function managedProxy(
  request: Request,
  claims: LlmProxyTokenClaims,
  fixture?: FixtureTransport,
) {
  requireManagedRoute(request, fixture)
  const { run, signal: turn, lease } = await managedLease(claims)
  const model = run.binding.model
  const cancel = new AbortController()
  const remaining = Math.min(run.cutoff.getTime(), claims.exp * 1000) - Date.now()

  if (remaining <= 0) throw stale()
  const signal = AbortSignal.any([
    turn,
    request.signal,
    cancel.signal,
    AbortSignal.timeout(Math.min(remaining, 300_000)),
  ])

  const requireOpen = () => {
    if (signal.aborted) throw stale()
  }

  requireOpen()
  const call = await managedRequest(request, model, signal)

  requireOpen()
  const hold = await reserveCall(lease, call.callId, call.fingerprint, {
    inputLimit: call.input,
    outputLimit: call.output,
    minimumOutput: Math.min(256, call.output),
  }).catch(async (error: unknown) => {
    // Admission was rolled back. Retain only the safe reason, never the request.
    if (
      error instanceof AppError &&
      (error.code === 'run_limit_reached' || error.code === 'managed_ai_exhausted')
    ) {
      await cloudStore().runs.updateOne(
        {
          _id: run._id,
          teamId: lease.teamId,
          userId: lease.userId,
          state: 'active',
          worker: lease.worker,
          fence: lease.fence,
        },
        { $set: { refusal: error.code } },
      )
    }
    throw error
  })
  const claim = { ...lease, holdId: hold._id }
  let sent: boolean

  try {
    requireOpen()
    if (!hold.outputLimit) throw stale()
    sent = await dispatchCall(claim)
  } catch (error) {
    await releaseUnsent(claim)
    throw error
  }
  if (!sent) {
    const existing = await cloudStore().holds.findOne({ _id: hold._id })

    return Response.json(
      {
        error: { code: 'managed_call_duplicate', message: 'This model call was already recorded.' },
        state: existing?.state ?? hold.state,
        ref: hold.supportRef,
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  const cleanup = watchRun(lease, cancel)

  try {
    signal.throwIfAborted()
    const output = hold.outputLimit
    const response = await dispatch(
      JSON.stringify({ ...call.body, max_tokens: output }),
      signal,
      fixture,
    )

    if (
      response.status !== 200 ||
      !response.body ||
      !/^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      void response.body?.cancel().catch(() => {
        // The provider may have already closed the stream.
      })
      throw pending()
    }

    return streamReceipt(
      response.body,
      claim,
      { model, input: call.input, output },
      { signal, cancel, cleanup },
    )
  } catch {
    cleanup()
    await settleCall(claim)
    throw pending()
  }
}
