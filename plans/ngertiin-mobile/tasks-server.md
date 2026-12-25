# Ngertiin Mobile server implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the phone the seven routes and the push payloads that [contracts](contracts.md) describes, without changing web, desktop or CLI behaviour.

**Architecture:** Small route modules next to the ones they extend. Short-lived secrets (pairing, notification answers) live in Redis as hashes and are single use. Push changes stay inside `apps/server/src/lib/push`.

**Tech Stack:** Bun, Hono, zod 3, ioredis, MongoDB, Rust (openab gateway), React (web pairing page).

## Global Constraints

- Work on `main`; commit only the files a task names. The working tree holds unrelated changes. Never `git add -A`.
- Code, errors, logs and comments in English. User-facing web text goes through `t()`.
- Every new route gets a line in `apps/server/src/routes/route-access.json`.
- Every secret token is `generateOpaqueToken()` and stored as `hashToken(token)`.
- No command, prompt, tool title, token or email in logs or push payloads, except the text that push already sends today.
- Run server tests from `apps/server` with `bun --no-env-file --smol test --isolate <file>`.
- After each task: `bun run typecheck` and `bunx eslint <changed files>` in `apps/server`.

## Files

| File | Task | Responsibility |
| --- | --- | --- |
| `apps/server/src/routes/mobile-config.ts` | S1 | Public capability document |
| `apps/server/src/lib/identity/pairing.ts`, `src/routes/auth-pairing.ts` | S2 | Pairing secret, status, session |
| `apps/server/src/routes/agent/permissions.ts` | S3 | Read and answer commands waiting in a direct chat |
| `apps/runtime/openab/crates/openab-gateway/src/adapters/acp_server.rs`, `openab-acp-permission.ts`, `openab-permission-bridge.ts` | S4 | Longer wait |
| `apps/server/src/lib/push/decision.ts`, `sender.ts`, `fcm.ts`, `notify.ts`; `src/routes/mobile-config.ts` | S5 | Decision data, categories, Android format, withdrawal |
| `apps/server/src/lib/push/answers.ts`, `src/routes/push-answers.ts` | S6 | One-use answer tokens |
| `apps/server/src/lib/push/live-activities.ts`, `live-activity-store.ts` | S7 | New state format, activity, Android card |
| `apps/web/src/views/settings/PairPhone.tsx`, `apps/web/src/views/PairLanding.tsx` | S8 | QR and landing page |

---

### Task MOB-S1: Mobile configuration

**Files:**
- Create: `apps/server/src/routes/mobile-config.ts`
- Test: `apps/server/src/routes/mobile-config.test.ts`
- Modify: `apps/server/src/index-app.ts` (mount), `apps/server/src/routes/route-access.json`

**Interfaces:**
- Produces: `GET /mobile/config` → `MobileConfig`; `export const MOBILE_CONTRACT = 1`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'bun:test'

import { createMobileConfigRoute } from './mobile-config'

test('names the web address and the push services it was given', async () => {
  const app = createMobileConfigRoute(() => ({
    webUrl: 'https://ngertiin.example',
    push: { ios: true, android: false },
  }))
  const response = await app.request('/config')

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('public, max-age=300')
  expect(await response.json()).toEqual({
    contract: 1,
    minimumApp: '1.0.0',
    name: 'Ngertiin',
    webUrl: 'https://ngertiin.example',
    features: { pairing: true, permissionAnswers: true, push: { ios: true, android: false } },
  })
})
```

- [ ] **Step 2: Run it.** `bun --no-env-file --smol test --isolate src/routes/mobile-config.test.ts` → FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
import { Hono } from 'hono'

import { config } from '@/config'

/** Raise only when an app already in the stores would misbehave. */
export const MOBILE_CONTRACT = 1
const MINIMUM_APP = '1.0.0'

type Deployment = { webUrl: string; push: { ios: boolean; android: boolean } }

// Public: an app from the store asks this before anyone has signed in, so it
// says what the server can do and nothing about who uses it.
export function createMobileConfigRoute(read: () => Deployment) {
  return new Hono().get('/config', (c) => {
    const { webUrl, push } = read()

    c.header('Cache-Control', 'public, max-age=300')

    return c.json({
      contract: MOBILE_CONTRACT,
      minimumApp: MINIMUM_APP,
      name: 'Ngertiin',
      webUrl,
      features: { pairing: true, permissionAnswers: true, push },
    })
  })
}

export const mobileConfigRoute = createMobileConfigRoute(() => ({
  webUrl: config.auth.workspaceOrigin ?? config.auth.publicBaseUrl,
  push: { ios: false, android: false },
}))
```

In `index-app.ts`, beside `app.route('/push', pushRoutes)`: `app.route('/mobile', mobileConfigRoute)`.
In `route-access.json`: `"GET /mobile/config": "public"`.
Set `features.pairing` and `features.permissionAnswers` to `true` only when S2 and S3 are merged; if S1 ships first, start with `false` and change the test in the same commit as S2 or S3. `features.push` stays `false` until S5, also on a server that already has push credentials.

- [ ] **Step 4: Run** the test and `src/routes/route-access.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(mobile): describe what a server offers a phone`

---

### Task MOB-S2: Pair a phone with a QR code

**Files:**
- Create: `apps/server/src/lib/identity/pairing.ts`, `apps/server/src/routes/auth-pairing.ts`
- Test: `apps/server/src/routes/auth-pairing.test.ts`
- Modify: `apps/server/src/index-app.ts`, `apps/server/src/lib/identity/step-up.ts` (`STEP_UP`), `apps/server/src/routes/route-access.json`

**Interfaces:**
- Consumes: `generateOpaqueToken`, `hashToken` (`@/lib/oauth/tokens`); `getNgertiinUserById` (`@/lib/identity/auth`); `issueSession` (`@/lib/identity/start-session`); `withRedis` (`@/lib/redis`).
- Produces: `POST /auth/pairings`, `GET /auth/pairings/:id`, `POST /auth/pairings/redeem`.

- [ ] **Step 1: Write the failing test.** The store takes its Redis calls as a parameter, so the test uses a `Map`.

```ts
import { beforeEach, expect, test } from 'bun:test'

import { createPairings } from '@/lib/identity/pairing'

let values: Map<string, string>
let pairings: ReturnType<typeof createPairings>

beforeEach(() => {
  values = new Map()
  pairings = createPairings({
    set: async (key, value) => void values.set(key, value),
    get: async (key) => values.get(key) ?? null,
    take: async (key) => {
      const value = values.get(key) ?? null

      values.delete(key)

      return value
    },
  })
})

test('a secret signs one phone in, once', async () => {
  const pairing = await pairings.create('user-1')

  expect(await pairings.status('user-1', pairing.id)).toEqual({ status: 'waiting' })
  expect(await pairings.redeem(pairing.secret, 'iPhone 16')).toBe('user-1')
  expect(await pairings.redeem(pairing.secret, 'iPhone 16')).toBeNull()
  expect(await pairings.status('user-1', pairing.id)).toEqual({
    status: 'connected',
    device: 'iPhone 16',
  })
})

test('the secret itself is never stored', async () => {
  const { secret } = await pairings.create('user-1')

  expect(JSON.stringify([...values])).not.toContain(secret)
})

test('another account cannot watch a pairing, and a guessed secret does nothing', async () => {
  const pairing = await pairings.create('user-1')

  expect(await pairings.status('user-2', pairing.id)).toEqual({ status: 'expired' })
  expect(await pairings.redeem('wrong', 'iPhone')).toBeNull()
  expect(await pairings.status('user-1', pairing.id)).toEqual({ status: 'waiting' })
})
```

- [ ] **Step 2: Run it** → FAIL, module not found.

- [ ] **Step 3: Implement the store**

```ts
// src/lib/identity/pairing.ts
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { withRedis } from '@/lib/redis'

export const PAIRING_TTL_S = 120

type Store = {
  set: (key: string, value: string, ttlSeconds: number) => Promise<void>
  get: (key: string) => Promise<string | null>
  /** Reads and deletes in one step, so two phones cannot both win. */
  take: (key: string) => Promise<string | null>
}
type Status = { userId: string; device?: string }

const secretKey = (secret: string) => `mobile-pairing:secret:${hashToken(secret)}`
const statusKey = (id: string) => `mobile-pairing:status:${id}`

export function createPairings(store: Store) {
  return {
    async create(userId: string) {
      const id = randomUUID()
      const secret = generateOpaqueToken()

      await store.set(statusKey(id), JSON.stringify({ userId } satisfies Status), PAIRING_TTL_S * 2)
      await store.set(secretKey(secret), JSON.stringify({ id, userId }), PAIRING_TTL_S)

      return { id, secret, expiresAt: new Date(Date.now() + PAIRING_TTL_S * 1000) }
    },
    /** Whose phone this is, or null when the secret is wrong, old or used. */
    async redeem(secret: string, device: string): Promise<string | null> {
      const raw = await store.take(secretKey(secret))

      if (!raw) return null
      const { id, userId } = JSON.parse(raw) as { id: string; userId: string }

      await store.set(
        statusKey(id),
        JSON.stringify({ userId, device } satisfies Status),
        PAIRING_TTL_S,
      )

      return userId
    },
    async status(userId: string, id: string) {
      const raw = await store.get(statusKey(id))
      const status = raw ? (JSON.parse(raw) as Status) : null

      if (status?.userId !== userId) return { status: 'expired' as const }

      return status.device
        ? { status: 'connected' as const, device: status.device }
        : { status: 'waiting' as const }
    },
  }
}

function unavailable(): never {
  throw new AppError(503, 'pairing_unavailable', 'Pairing is not available right now.')
}

export const pairings = createPairings({
  set: async (key, value, ttl) => {
    if ((await withRedis((redis) => redis.set(key, value, 'EX', ttl))) !== 'OK') unavailable()
  },
  get: (key) => withRedis((redis) => redis.get(key)),
  take: (key) => withRedis((redis) => redis.getdel(key)),
})
```

- [ ] **Step 4: Implement the routes**

```ts
// src/routes/auth-pairing.ts
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getNgertiinUserById } from '@/lib/identity/auth'
import { pairings } from '@/lib/identity/pairing'
import { issueSession } from '@/lib/identity/start-session'
import { signInDevice, signInSource } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'

export const pairingRoutes = new Hono<{ Variables: AuthVariables }>()

// The code on screen is worth a session, so creating one needs a signed-in,
// recently verified person (see STEP_UP), and redeeming asks no second factor again.
pairingRoutes.post('/', requireAuth, async (c) => {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to connect a phone.')
  const { id, secret, expiresAt } = await pairings.create(c.get('userId'))
  const origin = config.auth.workspaceOrigin ?? config.auth.publicBaseUrl

  c.header('Cache-Control', 'no-store')

  // After `#`, so the secret stays out of access logs and Referer headers.
  return c.json({ id, secret, url: `${origin}/pair#${secret}`, expiresAt }, 201)
})

pairingRoutes.post(
  '/redeem',
  zv('json', z.strictObject({ secret: z.string().min(20).max(200) })),
  async (c) => {
    const device = signInDevice(signInSource((name) => c.req.header(name)))
    const userId = await pairings.redeem(c.req.valid('json').secret, device)
    const user = userId ? await getNgertiinUserById(userId) : null

    if (!user)
      throw new AppError(410, 'pairing_expired', 'This code was used or is too old. Scan a new one.')
    c.header('Cache-Control', 'no-store')

    return c.json(await issueSession(c, user))
  },
)

pairingRoutes.get('/:id', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store')

  return c.json(await pairings.status(c.get('userId'), c.req.param('id')))
})
```

Mount before `app.route('/auth', auth)`: `app.route('/auth/pairings', pairingRoutes)`.
Add to `STEP_UP`, in the group that mints credentials: `[/^POST$/, /^\/auth\/pairings\/?$/],`.
Add to `route-access.json`: `"GET /auth/pairings/:id": "user"`, `"POST /auth/pairings": "user"`, `"POST /auth/pairings/redeem": "public"`.
`getNgertiinUserById` must refuse a disabled account; read it first, and if it does not, use the same check as `redeemNativeSession`.

- [ ] **Step 5: Add a route test** in the same file: with `useIdentity` and `useIdentitySessions` doubles (see `auth-native.test.ts`), assert that `POST /auth/pairings` without a session is `403`, that redeem returns a token starting with `nus_`, and that a second redeem is `410`.
- [ ] **Step 6: Run** both test groups, `step-up.test.ts` and `route-access.test.ts` → PASS.
- [ ] **Step 7: Check against real Redis.** With the dev server running, create and redeem with `curl`, then list `GET /auth/sessions`: the phone's name appears.
- [ ] **Step 8: Commit** `feat(auth): connect a phone with a one-use code`

---

### Task MOB-S3: Answer a command from anywhere

**Files:**
- Create: `apps/server/src/routes/agent/permissions.ts`
- Test: `apps/server/src/routes/agent/permissions.test.ts`
- Modify: `apps/server/src/routes/agent/routes-channels.ts` (register beside `registerChannelPermissions`), `apps/server/src/routes/route-access.json`

**Interfaces:**
- Consumes: `listPendingPreviewWaits`, `resolvePreviewDecision` (`decision-waiter.ts`); `getLiveTurn`; `getConversationBySessionId`, `recordAgentEvent`; `requireTeam`.
- Produces:

```ts
export type PendingPermission = {
  waitId: string
  kind: string            // ACP tool kind, 'other' when unknown
  title: string
  command?: string
  truncated?: true
  askedAt: string
  expiresAt: string
}
export async function pendingPermissions(userId: string, sessionId: string): Promise<PendingPermission[]>
export async function answerPermission(args: {
  userId: string; sessionId: string; waitId: string
  decision: 'approved' | 'rejected'; via: 'mobile' | 'notification'
}): Promise<boolean>
export function registerPermissions(router: Hono<{ Variables: AuthVariables }>): void
```

- [ ] **Step 1: Write the failing test** using the doubles from `bot-settings.test.ts`.

```ts
import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLiveTurn } from '@/lib/test/doubles/live-turn'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { registerPermissions } from './permissions'

import type { AuthVariables } from '@/middleware/auth'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let memory = portabilityDb()
let input: Record<string, unknown>
let signedIn: string | undefined
let viewer: string

useFakeRuntimeRequests()
useRedis({ withRedis: async () => null })
useDb({ db: () => memory })
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useLiveTurn({
  getLiveTurn: async () => ({
    startedAt: null,
    updatedAt: null,
    parts: [{ type: 'tool', id: 'call-1', name: 'Bash', input }],
  }),
})

const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', viewer)
  if (signedIn) c.set('sessionId', signedIn)
  await next()
})
registerPermissions(app)
app.onError(errorHandler)

const base = `/conversations/chat/permissions`
const answer = (waitId: string, decision: string) =>
  app.request(`${base}/${waitId}?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ decision }),
  })
const ask = () =>
  registerPreviewWait({ userId, sessionId: 'chat', kind: 'agent-permission', ref: 'call-1' })

beforeEach(async () => {
  memory = portabilityDb()
  input = { command: 'npm run migrate' }
  signedIn = 'session'
  viewer = userId
  await memory.collection('agent_conversations').insertOne({ sessionId: 'chat', userId, teamId })
})

test('the owner sees the command and answers it once', async () => {
  const { waitId } = await ask()
  const listed = await (await app.request(`${base}?teamId=${teamId}`)).json()

  expect(listed.permissions).toMatchObject([{ waitId, command: 'npm run migrate' }])
  expect(Date.parse(listed.permissions[0].expiresAt)).toBeGreaterThan(Date.now())
  expect((await answer(waitId, 'approved')).status).toBe(200)
  expect((await answer(waitId, 'rejected')).status).toBe(409)
  expect((await (await app.request(`${base}?teamId=${teamId}`)).json()).permissions).toEqual([])
})

test('someone else, or a token without a session, gets nothing', async () => {
  const { waitId } = await ask()

  viewer = 'cccccccccccccccccccccccc'
  expect((await answer(waitId, 'approved')).status).toBe(404)
  viewer = userId
  signedIn = undefined
  expect((await answer(waitId, 'approved')).status).toBe(403)
})

test('a long command is cut and says so', async () => {
  input = { command: 'x'.repeat(5_000) }
  await ask()
  const { permissions } = await (await app.request(`${base}?teamId=${teamId}`)).json()

  expect(permissions[0].command).toHaveLength(4_000)
  expect(permissions[0].truncated).toBe(true)
})
```

If the in-memory database names the collection differently, use the name `agentConversations()` returns in `lib/agent/db/shared.ts`.

- [ ] **Step 2: Run it** → FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
import { z } from 'zod'

import { getConversationBySessionId, recordAgentEvent } from '@/lib/agent/db'
import { getLiveTurn } from '@/lib/agent/live-turn'
import {
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { AppError } from '@/lib/errors'

import { requireTeam } from './channel-route-helpers'

import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const COMMAND_MAX = 4_000
const body = z.strictObject({ decision: z.enum(['approved', 'rejected']) })

export type PendingPermission = {
  waitId: string
  kind: string
  title: string
  command?: string
  truncated?: true
  askedAt: string
  expiresAt: string
}

function commandOf(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined
  const { command } = input as Record<string, unknown>

  if (typeof command === 'string') return command
  if (Array.isArray(command)) return command.map(String).join(' ')

  return JSON.stringify(input, null, 2)
}

/** The commands this person's own turn in this conversation is waiting on. */
export async function pendingPermissions(
  userId: string,
  sessionId: string,
): Promise<PendingPermission[]> {
  const waits = (await listPendingPreviewWaits(userId, sessionId)).filter(
    (wait) => wait.kind === 'agent-permission',
  )

  if (waits.length === 0) return []
  const turn = await getLiveTurn(userId, sessionId)

  return waits.map((wait) => {
    const part = turn?.parts.find((item) => item.type === 'tool' && item.id === wait.ref)
    const tool = part?.type === 'tool' ? part : undefined
    const command = commandOf(tool?.input)

    return {
      waitId: wait.waitId,
      kind: 'execute',
      title: tool?.name ?? 'Tool',
      ...(command ? { command: command.slice(0, COMMAND_MAX) } : {}),
      ...(command && command.length > COMMAND_MAX ? { truncated: true as const } : {}),
      askedAt: new Date(wait.createdAt).toISOString(),
      expiresAt: new Date(
        wait.expiresAt ?? wait.createdAt + OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
      ).toISOString(),
    }
  })
}

/** False when it was already answered, timed out or superseded. */
export async function answerPermission(args: {
  userId: string
  sessionId: string
  waitId: string
  decision: 'approved' | 'rejected'
  via: 'mobile' | 'notification'
}): Promise<boolean> {
  const { userId, sessionId, waitId, decision, via } = args
  const pending = await listPendingPreviewWaits(userId, sessionId)

  // Only a command. Other waits carry choices this answer cannot express.
  if (!pending.some((wait) => wait.waitId === waitId && wait.kind === 'agent-permission'))
    return false
  if (!(await resolvePreviewDecision({ userId, sessionId, waitId, payload: { decision } })))
    return false
  recordAgentEvent({
    conversationId: sessionId,
    userId,
    event: 'decision.answered',
    data: { requestId: waitId, decision, via },
  })

  return true
}

async function ownConversation(c: Context<{ Variables: AuthVariables }>) {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to review a request.')
  const teamId = await requireTeam(c)
  const sessionId = c.req.param('sessionId') ?? ''
  const conversation = await getConversationBySessionId(sessionId)

  if (conversation?.userId !== c.get('userId') || conversation.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  c.header('Cache-Control', 'no-store')

  return { userId: conversation.userId, sessionId }
}

export function registerPermissions(router: Hono<{ Variables: AuthVariables }>) {
  router.get('/conversations/:sessionId/permissions', async (c) => {
    const { userId, sessionId } = await ownConversation(c)

    return c.json({ permissions: await pendingPermissions(userId, sessionId) })
  })
  router.post('/conversations/:sessionId/permissions/:waitId', async (c) => {
    const input = body.safeParse(await c.req.json().catch(() => null))

    if (!input.success) throw new AppError(400, 'invalid_request', 'Invalid decision.')
    const { userId, sessionId } = await ownConversation(c)
    const waitId = c.req.param('waitId')

    if (!(await answerPermission({ userId, sessionId, waitId, via: 'mobile', ...input.data })))
      throw new AppError(409, 'expired', 'This request is no longer pending.')

    return c.json({ ok: true })
  })
}
```

Add `expiresAt?: number` to `PreviewWait` and to the arguments of `registerPreviewWait` in `decision-waiter.ts`; S4 fills it. In the `kind` field use the tool kind from the runtime snapshot when the live part carries one.
Register: `registerPermissions(channelRoutes)` after `registerChannelPermissions(channelRoutes)`.
`route-access.json`: `"GET /agent/conversations/:sessionId/permissions": "user"`, `"POST /agent/conversations/:sessionId/permissions/:waitId": "user"`.

- [ ] **Step 4: Run** the test, `bot-settings.test.ts` and `route-access.test.ts` → PASS.
- [ ] **Step 5: Prove the assumption on a real turn.** With the dev stack: open a direct chat with a Codex Bot in Auto Mode, ask for a command that needs approval, close the browser tab, answer with `curl -X POST …/permissions/<waitId> -d '{"decision":"approved"}'`. Reopen the chat: the command ran and the reply is complete. Repeat with Claude and with `rejected`. If the turn does not continue without an open stream, stop and fix the adoption path in `chat-preview-resume.ts` before any other task.
- [ ] **Step 6: Commit** `feat(agent): answer a waiting command over REST`

---

### Task MOB-S4: Give people eight minutes

The gateway ends a turn after 180 quiet seconds, even while it waits for a person. Computers update their runtime on their own schedule, so the server may use the longer wait only when that runtime says it supports it. The gateway says so in the request itself.

**Files:**
- Modify: `apps/runtime/openab/crates/openab-gateway/src/adapters/acp_server.rs` (`ClientRequestHandle`, `relay_permission`, the prompt loop)
- Modify: `apps/server/src/lib/claude-code-preview/acp-permissions.ts`, `openab-acp-permission.ts`, `openab-permission-bridge.ts`, `decision-waiter.ts`
- Test: Rust unit test in the same module; `openab-permission-bridge.test.ts`, `openab-acp-permission.test.ts`

**Interfaces:**
- Produces: `_meta["dev.openab/permissionWaitSecs"]: number` on `session/request_permission`; `OpenAbPermissionRequest.waitMs?: number`; `permissionWaitMs(request): number`.

- [ ] **Step 1: Write the failing server test**

```ts
import { expect, test } from 'bun:test'

import { permissionWaitMs } from './openab-permission-bridge'

test('an older runtime keeps two minutes; a newer one gets eight, never more than it offers', () => {
  expect(permissionWaitMs({})).toBe(120_000)
  expect(permissionWaitMs({ waitMs: 900_000 })).toBe(480_000)
  expect(permissionWaitMs({ waitMs: 200_000 })).toBe(200_000)
})
```

- [ ] **Step 2: Run it** → FAIL, no such export.

- [ ] **Step 3: Implement on the server**

```ts
// openab-permission-bridge.ts, beside the existing constant
// An older gateway ends a quiet turn after three minutes, even while a person
// decides. One that pauses its clock says how long it will wait.
export const OPENAB_PERMISSION_DECISION_TIMEOUT_MS = 2 * 60_000
const LONGEST_WAIT_MS = 8 * 60_000 // below the 10 minutes after which a turn reads as stalled

export function permissionWaitMs(request: { waitMs?: number }): number {
  return Math.min(request.waitMs ?? OPENAB_PERMISSION_DECISION_TIMEOUT_MS, LONGEST_WAIT_MS)
}
```

In `handleOpenAbPermissionRequest`: compute `const timeoutMs = permissionWaitMs(request)` before `registerWait`, pass `expiresAt: Date.now() + timeoutMs` to `registerWait`, and use `timeoutMs` in `awaitDecision`. Update the two exact-match expectations in the existing test (`waits` gains `expiresAt: expect.any(Number)`).
In `acp-permissions.ts` add `waitMs?: number` to `OpenAbPermissionRequest`. In `parsePermissionRequest` (`openab-acp-permission.ts`) read it:

```ts
const seconds = (params as { _meta?: Record<string, unknown> })._meta?.['dev.openab/permissionWaitSecs']
const waitMs = typeof seconds === 'number' && seconds > 0 ? seconds * 1000 : undefined
```

and spread `...(waitMs ? { waitMs } : {})` into the returned request. Add one parse test for a missing, a numeric and a string value.

- [ ] **Step 4: Run** both test files → PASS.

- [ ] **Step 5: Write the failing Rust test** in the module's test block

```rust
#[tokio::test]
async fn an_open_permission_is_counted_until_it_is_answered() {
    let waits = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    {
        let _open = super::OpenPermission::begin(&waits);
        assert_eq!(waits.load(std::sync::atomic::Ordering::Acquire), 1);
    }
    assert_eq!(waits.load(std::sync::atomic::Ordering::Acquire), 0);
}
```

- [ ] **Step 6: Run** `cargo test -p openab-gateway an_open_permission` in `apps/runtime/openab` → FAIL, not found.

- [ ] **Step 7: Implement in the gateway**

```rust
/// One open `session/request_permission`. While it lives, a quiet turn is a person
/// deciding, not an agent that hung. Dropping it covers answer, timeout and cancel alike.
struct OpenPermission(Arc<AtomicUsize>);

impl OpenPermission {
    fn begin(waits: &Arc<AtomicUsize>) -> Self {
        waits.fetch_add(1, Ordering::AcqRel);
        Self(waits.clone())
    }
}

impl Drop for OpenPermission {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Whether this session's current connection is waiting for a person.
fn permission_open(registry: Option<&AcpReplyRegistry>, channel_id: &str) -> bool {
    registry.is_some_and(|registry| {
        let reg = registry.lock().unwrap_or_else(|e| e.into_inner());
        reg.get(channel_id)
            .and_then(|sink| sink.permission_relay.as_ref())
            .is_some_and(|handle| handle.waits.load(Ordering::Acquire) > 0)
    })
}
```

Then:
1. Add `waits: Arc<AtomicUsize>` to `ClientRequestHandle` and `waits: Arc::new(AtomicUsize::new(0))` at its two production and four test constructors.
2. In `relay_permission`, after `object.insert("sessionId", …)`:

```rust
let meta = object.entry("_meta").or_insert_with(|| json!({}));
if let Some(meta) = meta.as_object_mut() {
    meta.insert(
        "dev.openab/permissionWaitSecs".into(),
        json!(PERMISSION_RELAY_TIMEOUT_SECS),
    );
}
let _open = OpenPermission::begin(&handle.waits);
```

3. In the prompt loop, before the existing `Err(_)` arm:

```rust
// The relay has its own limit, so this cannot wait forever.
Err(_) if permission_open(state.acp_reply_registry.as_ref(), &channel_id) => continue,
```

- [ ] **Step 8: Run** `cargo test -p openab-gateway` → PASS.
- [ ] **Step 9: Check on a runtime.** Build the development runtime, ask for a command, wait 4 minutes, approve: the turn continues. Then ask again and wait 9 minutes: the Bot says the request timed out. Then repeat the first check against an unmodified runtime: it still ends at 2 minutes with the right message.
- [ ] **Step 10: Commit** `feat(runtime): wait up to eight minutes for a person's approval`

---

### Task MOB-S8: "Sambungkan ponsel" on the web

**Files:**
- Create: `apps/web/src/views/settings/PairPhone.tsx`, `apps/web/src/views/PairLanding.tsx`; Test: `apps/web/src/views/settings/PairPhone.test.tsx`
- Modify: `apps/web/src/views/settings/SecuritySection.tsx`, the web API client beside `atlasListSignInSessions`, the web router for `/pair`, `apps/server/src/routes/workspace-route-policy.ts` (allow the two signed-in pairing routes), `deploy/production/Caddyfile` and `Caddyfile.proxy` (`path /teams /teams/* /invitations/* /pair`)

**Interfaces:**
- Consumes: `POST /auth/pairings`, `GET /auth/pairings/:id` (S2); `encode` from `uqr` as in `TotpSetup.tsx`.

- [ ] **Step 1: Write the failing test.** Render `PairPhone` with a fake API: it shows a QR, asks for the status every 2 s, shows "iPhone 16 is connected" when connected, and asks for a new code when the first expires while the panel is open.
- [ ] **Step 2: Run it** → FAIL.
- [ ] **Step 3: Implement.** A card above the signed-in devices: title "Connect a phone", one sentence, button "Show code". Then the QR (white quiet zone in both themes, 220 px), a countdown, and the server address under it for typing by hand. A new code replaces an expired one by itself while the page is visible. When connected: the device name and "Sign out this phone", which uses the existing session list. Step-up errors reuse the existing "confirm it's you" dialog.
- [ ] **Step 4: Landing page.** `/pair` is public and reads nothing from the server: it says the code must be scanned inside the app, offers "Open Ngertiin" (`ngertiin://pair?server=<origin>#<secret>` built in the browser from `location.hash`), and links to the stores once they exist.
- [ ] **Step 5: Check in the browser**: Paper and Ink, a narrow window, keyboard only. Scan the QR with a phone camera: it opens `/pair` on the deployed origin.
- [ ] **Step 6: Commit** `feat(web): show a code that connects a phone`

---

### Task MOB-S5: Push that carries its decision

**Files:**
- Create: `apps/server/src/lib/push/decision.ts`; Test: `apps/server/src/lib/push/decision.test.ts`
- Modify: `apps/server/src/lib/push/{sender,fcm,notify,turn-outcome,apns}.ts` and their tests; `apps/server/src/lib/claude-code-preview/runtime-state-store.ts` (call the withdrawal hook beside `notifyLiveActivities`); `apps/server/src/routes/agent/routes-conversation-decisions.ts`; `apps/server/src/routes/mobile-config.ts` (offer push)

**Interfaces:**
- Produces:

```ts
export type PushDecision =
  | { kind: 'permission'; id: string; expiresAt: string; answerToken?: string }
  | { kind: 'question'; id: string; expiresAt?: string; answerToken?: string }
export function pushDecision(run: NotifiableRun, conversation: PushConversation | null, now: number): PushDecision | undefined
export const pushCategory = (decision?: PushDecision) => 'NGERTIIN_PERMISSION' | 'NGERTIIN_QUESTION' | 'REPLY'
export const collapseId = (sessionId: string, decision?: PushDecision) => string
```

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, test } from 'bun:test'

import { collapseId, pushCategory, pushDecision } from './decision'
import { fcmMessage } from './fcm'

const frame = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`
const run = (frames: string[]) => ({
  userId: 'u', sessionId: 's', createdAt: 0, frames,
  abortController: { signal: { aborted: false } },
})
const now = Date.parse('2026-12-24T07:00:00Z')

test('a command names its wait, and expires with it', () => {
  const frames = [frame({ type: 'tool-approval-request', toolCallId: 't', approvalId: 'openab:w-1' })]
  const decision = pushDecision(run(frames), null, now)

  expect(decision).toEqual({ kind: 'permission', id: 'w-1', expiresAt: '2026-12-24T07:02:00.000Z' })
  expect(pushCategory(decision)).toBe('NGERTIIN_PERMISSION')
  expect(collapseId('s', decision)).toBe('decision:w-1')
})

test('only a question a line of text can answer gets a reply button', () => {
  const ask = (extra: object) =>
    pushDecision(run([]), { inputRequests: [{ id: 'q', status: 'open', category: 'general', ...extra }] } as never, now)

  expect(ask({})).toMatchObject({ kind: 'question', id: 'q' })
  for (const extra of [{ secretName: 'KEY' }, { planId: 'p' }, { fields: [{}] }, { questions: [{}, {}] }, { skillImport: {} }])
    expect(ask(extra)).toBeUndefined()
})

test('Android text is in `message`, and `body` is data', () => {
  const { data } = fcmMessage({
    server: 'https://ngertiin.example',
    token: 't', userId: 'u', teamId: 'team', sessionId: 's', title: 'Ada', body: 'Done', badge: 2,
  }).message

  expect(data).toMatchObject({ title: 'Ada', message: 'Done', badge: '2', tag: 's', channelId: 'updates' })
  expect(JSON.parse(data.body)).toMatchObject({
    server: 'https://ngertiin.example', accountId: 'u', teamId: 'team', sessionId: 's',
  })
})
```

- [ ] **Step 2: Run them** → FAIL.

- [ ] **Step 3: Implement `decision.ts`**

```ts
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'

import type { PushConversation } from './notification-identity'
import type { NotifiableRun } from './turn-outcome'

export type PushDecision =
  | { kind: 'permission'; id: string; expiresAt: string; answerToken?: string }
  | { kind: 'question'; id: string; expiresAt?: string; answerToken?: string }

/** The newest command this turn is waiting on: its approval frame names the wait. */
function openPermission(frames: readonly string[]): string | undefined {
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i]!

    if (!frame.includes('"tool-approval-request"')) continue
    const id = /"approvalId":"openab:([^"]+)"/.exec(frame)?.[1]

    if (id) return id
  }

  return undefined
}

export function pushDecision(
  run: Pick<NotifiableRun, 'frames'>,
  conversation: PushConversation | null,
  now: number,
): PushDecision | undefined {
  const waitId = openPermission(run.frames)

  if (waitId)
    return {
      kind: 'permission',
      id: waitId,
      expiresAt: new Date(now + OPENAB_PERMISSION_DECISION_TIMEOUT_MS).toISOString(),
    }
  const question = conversation?.inputRequests?.findLast((item) => item.status === 'open')

  // A plan, a secret, an installation or several questions need the whole card.
  if (
    !question ||
    question.planId ||
    question.secretName ||
    question.fields ||
    question.providers ||
    question.credentials ||
    question.skillImport ||
    question.questions
  )
    return undefined

  return { kind: 'question', id: question.id }
}

export const pushCategory = (decision?: PushDecision) =>
  decision?.kind === 'permission'
    ? 'NGERTIIN_PERMISSION'
    : decision?.kind === 'question'
      ? 'NGERTIIN_QUESTION'
      : 'REPLY'

/** A decision replaces only itself, so a later reply does not hide it. */
export const collapseId = (sessionId: string, decision?: PushDecision) =>
  decision ? `decision:${decision.id}` : sessionId
```

Extend `PushConversation` with `inputRequests?` using the server's own stored type. Put the real expiry on the approval frame (`expiresAt` beside `approvalId` in `openab-permission-bridge.ts`) and read it here, so the eight minutes of S4 reach the phone; keep the constant as the fallback.

- [ ] **Step 4: Use it**
  - `Alert` gains `decision?: PushDecision`. `alertUser` adds `server` (the public origin, a new notifier dependency) and `decision` to the iOS payload, sets `aps.category` from `pushCategory`, adds `'interruption-level': 'time-sensitive'` for a decision, and passes `collapseId(sessionId, decision)` to `send`.
  - `SESSION_ALERT_APS` loses `category` and `mutable-content` (no notification extension in this app).
  - `fcmMessage` returns the data in [contracts, API-7](contracts.md#alert-payload-extend--mob-s5): `title`, `message`, `body: JSON.stringify({server, accountId, teamId, sessionId, decision, botAvatar, botProvider})`, `tag: collapseId(…)`, `channelId: decision ? 'decisions' : 'updates'`, `categoryId`, `badge`.
  - `deliver` in `notify.ts` computes the decision once per run and puts it in the alert.
  - Update the exact-match expectations in `fcm.test.ts`, `apns.test.ts` and `notify.test.ts` to the new shape. A Code Task test must still see only the generic text.

- [ ] **Step 5: Withdraw answered decisions.** In Redis keep a set `push:open:<sessionId>` of decision IDs that were pushed (expiry 1 hour). Add to the notifier:

```ts
async decisionsClosed(sessionId: string, stillOpen: readonly string[], text: string): Promise<void>
```

  It reads the set, and for every ID not in `stillOpen` sends each watcher an alert with the same collapse ID, `sound` absent, `interruption-level: passive`, no category and `body: text`, then removes the ID. Call it (a) next to both `notifyLiveActivities(conversationId, snapshot)` calls with the wait IDs in `snapshot.requests`, and (b) after a successful `answer` and `resolve` of a question. `text` is "Already answered" or "This request timed out". Test with the injected `send`: push a command, close it, expect exactly one second payload with the same collapse ID and no category; close again, expect none.

- [ ] **Step 6: Tell the app.** The new payloads show in the app, so `mobile-config.ts` from S1 may now offer push:

```ts
import { apnsCredentials } from '@/lib/push/apns'
import { fcmProjectId } from '@/lib/push/fcm'

// in mobileConfigRoute, instead of the two `false`
push: { ios: apnsCredentials() !== null, android: fcmProjectId() !== null },
```

- [ ] **Step 7: Run** `src/lib/push`, `src/routes/mobile-config.test.ts` and `src/lib/claude-code-preview/runtime-state-store.test.ts` → PASS.
- [ ] **Step 8: Commit** `feat(push): carry the decision a notification asks for`

---

### Task MOB-S6: Answer from the notification

**Files:**
- Create: `apps/server/src/lib/push/answers.ts`, `apps/server/src/routes/push-answers.ts`; Test: `apps/server/src/routes/push-answers.test.ts`
- Modify: `apps/server/src/lib/push/notify.ts` (mint), `apps/server/src/routes/push-devices.ts` (`lockScreenAnswers`), `apps/server/src/lib/push/devices.ts`, `apps/server/src/index-app.ts`, `apps/server/src/routes/route-access.json`

**Interfaces:**
- Consumes: `answerPermission` (S3), the store shape of S2, `answerDecision` used by the decisions route.
- Produces: `answerTokens.mint(grant, ttlSeconds): Promise<string | null>`, `answerTokens.take(token): Promise<AnswerGrant | null>`, `POST /push/answers` with the token in the body.

```ts
export type AnswerGrant = {
  userId: string
  teamId: string
  sessionId: string
  deviceId: string
  kind: 'permission' | 'question'
  id: string
}
```

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'

import { createPushAnswerRoute } from './push-answers'

import type { AnswerGrant } from '@/lib/push/answers'

const grant: AnswerGrant = {
  userId: 'u', teamId: 't', sessionId: 's', deviceId: 'd', kind: 'permission', id: 'w-1',
}

function setup(current: AnswerGrant | null, registered = true) {
  const answered: unknown[] = []
  let left = current
  const app = createPushAnswerRoute({
    take: async () => {
      const taken = left

      left = null

      return taken
    },
    registered: async () => registered,
    permission: async (input) => (answered.push(input), true),
    question: async (input) => (answered.push(input), true),
  })

  app.onError(errorHandler)
  const post = (body: unknown) =>
    app.request('/answers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'token', ...(body as object) }),
    })

  return { answered, post }
}

test('a token answers its own decision once', async () => {
  const { answered, post } = setup(grant)

  expect((await post({ decision: 'rejected' })).status).toBe(200)
  expect((await post({ decision: 'approved' })).status).toBe(410)
  expect(answered).toEqual([{ grant, decision: 'rejected' }])
})

test('text cannot answer a command, and a signed-out phone cannot answer at all', async () => {
  const text = setup(grant)

  expect((await text.post({ text: 'yes' })).status).toBe(400)
  expect(text.answered).toEqual([])
  const gone = setup(grant, false)

  expect((await gone.post({ decision: 'approved' })).status).toBe(410)
  expect(gone.answered).toEqual([])
})
```

- [ ] **Step 2: Run it** → FAIL.

- [ ] **Step 3: Implement**

```ts
// src/routes/push-answers.ts
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import type { AnswerGrant } from '@/lib/push/answers'

type Deps = {
  take: (token: string) => Promise<AnswerGrant | null>
  /** The phone still belongs to this account: signing out ends its buttons too. */
  registered: (grant: AnswerGrant) => Promise<boolean>
  permission: (input: { grant: AnswerGrant; decision: 'approved' | 'rejected' }) => Promise<boolean>
  question: (input: { grant: AnswerGrant; text: string }) => Promise<boolean>
}

const token = z.string().min(1).max(200)
const answer = z.union([
  z.strictObject({ token, decision: z.enum(['approved', 'rejected']) }),
  z.strictObject({ token, text: z.string().trim().min(1).max(4_000) }),
])
const expired = () => new AppError(410, 'answer_expired', 'This request is no longer open.')

// Public: the token is the permission. It names one decision and works once,
// so a phone can answer while the app, and its session, are not running. It is in
// the body because request logs keep paths.
export function createPushAnswerRoute(deps: Deps) {
  return new Hono().post('/answers', async (c) => {
    const body = answer.safeParse(await c.req.json().catch(() => null))
    const grant = body.success ? await deps.take(body.data.token) : null

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid answer.')
    if (!grant || !(await deps.registered(grant))) throw expired()
    if ('decision' in body.data !== (grant.kind === 'permission'))
      throw new AppError(400, 'invalid_request', 'Invalid answer.')
    const done =
      'decision' in body.data
        ? await deps.permission({ grant, decision: body.data.decision })
        : await deps.question({ grant, text: body.data.text })

    if (!done) throw expired()

    return c.json({ ok: true })
  })
}
```

```ts
// src/lib/push/answers.ts
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { withRedis } from '@/lib/redis'

export type AnswerGrant = {
  userId: string
  teamId: string
  sessionId: string
  deviceId: string
  kind: 'permission' | 'question'
  id: string
}

const key = (token: string) => `push:answer:${hashToken(token)}`

export const answerTokens = {
  /** Null without Redis: the notification then opens the app instead. */
  async mint(grant: AnswerGrant, ttlSeconds: number): Promise<string | null> {
    const token = generateOpaqueToken()
    const stored = await withRedis((redis) =>
      redis.set(key(token), JSON.stringify(grant), 'EX', ttlSeconds),
    )

    return stored === 'OK' ? token : null
  },
  async take(token: string): Promise<AnswerGrant | null> {
    const raw = await withRedis((redis) => redis.getdel(key(token)))

    return raw ? (JSON.parse(raw) as AnswerGrant) : null
  },
}
```

- [ ] **Step 4: Wire it**
  - `permission` calls `answerPermission({...grant, waitId: grant.id, decision, via: 'notification'})` after `getReadableConversation(grant.sessionId, grant.userId, grant.teamId)` still returns the conversation.
  - Move the body of the decisions answer route, from the `current` lookup to `answerDecision`, into `answerInputRequest(args)` in `lib/agent/answer-input-request.ts`. The route and `question` both call it, so archive, project and origin checks cannot drift apart.
  - The registration schema gains `lockScreenAnswers: z.boolean().optional()` for both systems. `alertUser` mints one token per device whose flag is `true`; the time limit is the decision's expiry, or one hour for a question. An alert without a token carries no category: its buttons could not work while the app is closed, and a tap opens the card.
  - Mount public and before `pushRoutes`, whose `requireAuth` covers `*`. `route-access.json`: `"POST /push/answers": "public"`.

- [ ] **Step 5: Run** the new test, `push-devices.test.ts`, the decisions route tests and `route-access.test.ts` → PASS.
- [ ] **Step 6: Commit** `feat(push): answer one decision with a one-use token`

---

### Task MOB-S7: Live Activity and Android card

**Files:**
- Create: `apps/server/src/lib/push/pixel-face-png.ts`, `pixel-face-png.test.ts`
- Modify: `apps/server/src/lib/push/live-activities.ts`, `live-activity-store.ts`, `badge.ts` or `fcm.ts` (activity message), `live-activities.test.ts`

**Interfaces:**
- Produces: `liveActivityStep(state): LiveActivityStep`, where `type LiveActivityStep = 'think' | 'read' | 'edit' | 'execute' | 'search' | 'fetch' | 'other'`; `liveActivityState(card): { name: 'TurnActivity'; props: string }`; `pixelFacePng(avatar: string): string` (data URI); FCM data `{ kind: 'activity', card: string }`.

- [ ] **Step 1: Write the failing tests**

```ts
test('the lock screen learns the kind of work, never its title', () => {
  const state = {
    schemaVersion: 2, state: 'active',
    tools: [
      { id: '1', kind: 'read', status: 'completed' },
      { id: '2', kind: 'execute', status: 'in_progress', title: 'rm -rf build && deploy' },
    ],
  } as never

  expect(liveActivityStep(state)).toBe('execute')
  expect(liveActivityStep({ ...(state as object), tools: [] } as never)).toBe('think')
  expect(liveActivityStep({ ...(state as object), tools: [{ id: '3', kind: 'switch_mode', status: 'in_progress' }] } as never)).toBe('other')
})

test('the state has the shape expo-widgets reads', () => {
  const card = liveActivityCard([
    { sessionId: 's', teamId: 't', title: 'Rilis', phase: 'running', step: 'edit', startedAt: new Date(1_000), tokens: [], updatedAt: new Date() },
  ])
  const state = liveActivityState(card)

  expect(state.name).toBe('TurnActivity')
  expect(JSON.parse(state.props)).toEqual({
    sessions: [{ id: 's', teamId: 't', title: 'Rilis', phase: 'running', activity: 'edit', startedAt: 1 }],
    more: 0, active: 1,
  })
})
```

```ts
// pixel-face-png.test.ts
import { expect, test } from 'bun:test'

import { BOT_AVATARS } from '@/lib/agent/bot-avatars'
import { pixelFacePng } from './pixel-face-png'

test('every built-in face is a small PNG that fits a push three times over', () => {
  for (const avatar of BOT_AVATARS) {
    const face = pixelFacePng(avatar)

    expect(face.startsWith('data:image/png;base64,iVBOR')).toBe(true)
    expect(face.length).toBeLessThan(1_000)
  }
})
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**

```ts
const STEPS = new Set(['think', 'read', 'edit', 'execute', 'search', 'fetch'])
export type LiveActivityStep = 'think' | 'read' | 'edit' | 'execute' | 'search' | 'fetch' | 'other'

/** The kind of the newest running tool. Titles can hold a command or a path, so they stay out. */
export function liveActivityStep(state: SessionExecutionState): LiveActivityStep {
  const tool = state.tools?.findLast((item) => item.status === 'in_progress' || item.status === 'pending')

  if (!tool) return 'think'

  return STEPS.has(tool.kind ?? '') ? (tool.kind as LiveActivityStep) : 'other'
}

export const liveActivityState = (card: ReturnType<typeof liveActivityCard>) => ({
  name: 'TurnActivity',
  props: JSON.stringify(card),
})
```

  - `LiveActivitySession` gains `step?`, `startedAt?`, `avatar?`. `setPhase(sessionId, phase, step)` returns the session when the phase changed, or when `step` changed and the last delivery was at least 15 s ago. It sets `startedAt` when the phase becomes `running` from a finished one.
  - `liveActivityCard` adds `activity`, `startedAt` in seconds and, on the first session only, `face: pixelFacePng(avatar)`. Leave `face` out when the session has no avatar.

```ts
// pixel-face-png.ts
import { crc32, deflateSync } from 'node:zlib'

import { GRID, renderPixels, samplePose } from '../../../../../packages/pixel-avatar/engine.ts'
import { resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe.ts'

// SwiftUI smooths small images, so the pixels are enlarged here: 192 px covers 56 pt at 3x.
const SCALE = 6
const SIZE = GRID * SCALE

function chunk(name: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(name), data])
  const out = Buffer.alloc(body.length + 8)

  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)

  return out
}

/** A still face as a palette PNG in a data URI, small enough to travel inside a push. */
export function pixelFacePng(avatar: string): string {
  const pixels = renderPixels(resolvePixelAvatar(avatar), samplePose('still', 0))
  const palette = [...new Set(pixels)]
  const rows = Buffer.alloc(SIZE * (SIZE + 1))

  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      rows[y * (SIZE + 1) + 1 + x] = palette.indexOf(
        pixels[Math.floor(y / SCALE) * GRID + Math.floor(x / SCALE)]!,
      )
  const header = Buffer.alloc(13)

  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header.set([8, 3], 8)
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('PLTE', Buffer.concat(palette.map((c) => Buffer.from((c ?? '#000000').slice(1), 'hex')))),
    chunk('tRNS', Buffer.from(palette.map((c) => (c ? 255 : 0)))),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])

  return `data:image/png;base64,${png.toString('base64')}`
}
```

  - Both payloads use `liveActivityState(card)`; the start payload uses `'attributes-type': 'LiveActivityAttributes'`.
  - A step-only update uses APNs priority 5; add `priority?: 5 | 10` to `ApnsRequest`, default 10.
  - `join` and `deliver` also send the card to the watcher's Android devices as an FCM data message `{kind: 'activity', card: JSON.stringify(card)}`, priority `NORMAL`, collapse key `activity`. Android has no activity token, so the same phase and 15-second rule decides when.
- [ ] **Step 4: Update** the exact expectations in `live-activities.test.ts` and `live-activity-store` doubles. Run `src/lib/push` → PASS.
- [ ] **Step 5: Commit** `feat(push): show the kind of work on the lock screen`

---

## Order and self-check

`S3` first, because it proves the main assumption. Then `S1`, `S2`, `S8` in that order, and `S4` alone. That is all the server work until wave 6, where `S5` → `S6` → `S7` follow just before the app's A13. After S8 and again after S7, regenerate the API document with `bun run generate:api` if the schema script covers the new routes, and run the whole server suite once.

| Contract | Task |
| --- | --- |
| Mobile configuration | S1 |
| Pairing, step-up, one use, landing | S2, S8 |
| Command list and answer | S3 |
| Eight minutes, old runtimes safe | S4 |
| Decision in push, Android format, withdrawal, generic Code text | S5 |
| Answer token, sign-out ends it, user switch | S6 |
| Live Activity format, Android card, no titles | S7 |
