# Ngertiin Mobile app implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Expo app in `apps/mobile` that looks and behaves like the approved prototype against a real Ngertiin server.

**Architecture:** Expo Router screens over TanStack Query. The team event stream invalidates queries; only the live chat turn keeps its own state. Screens port the prototype files; logic that can be wrong (streams, decisions, diffs, desktop input) lives in small pure modules with tests.

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript, Uniwind with Tailwind 4, Reanimated 4, Gesture Handler 3, Skia, TanStack Query 5, expo-sqlite, expo-notifications, expo-widgets, Jest, Maestro. Versions and reasons: [Libraries](../ngertiin-mobile.md#libraries).

## Global Constraints

- iOS 17.0 and Android 10 (API 29) minimum. iOS ID `ai.ngertiin.ios`, Android ID `ai.ngertiin.android`, scheme `ngertiin`.
- iOS first. Write the `android:` classes and Android branches of the prototype while porting, but run and check only iOS until A22. At the end of each wave `bunx expo export --platform android` must still bundle.
- Node 24, Bun as package manager, `bunx expo install` for every Expo-managed package.
- Look up the current documentation of a library before its first use. Do not write its API from memory.
- `packages/*` and `apps/web/shared` may be imported. From `apps/web/src/api` only `import type`. Nothing else from `apps/web`.
- Exact sizes, colours, motion and words: [experience](experience.md). Exact calls: [contracts](contracts.md).
- Session tokens only in SecureStore. Never in logs, the query cache, widgets or error text.
- No state is shown as done before the server confirms it.
- Every gesture has a button or accessibility action. Every screen works in Paper, Ink, reduced motion and the largest text size.
- Files stay under 300 lines, as in the rest of the repository.
- Work on `main`, commit only the task's files.

## How to port a prototype screen

Each UI task names a source file in `apps/web/src/gallery-mobile`. Port it like this, then connect the data.

| Prototype | App |
| --- | --- |
| `div`, `span`, `p`, `h1` | `View`, `Text` from the kit (`T` sets font, scaling and colour) |
| `button` + `Press` | `Press` from the kit (Pressable, scale 0.97, haptic) |
| `className="…"` | Same classes. `os === 'ios' ? a : b` becomes `ios:a android:b` |
| `rgb(var(--color-x))` in a style | `useCSSVariable` or the same class |
| `.m-dark` | `<ScopedTheme theme="stage">` |
| `motion.div` with `spring` | `Animated.View` with `withSpring(v, SPRING)` |
| framer drag handlers | Gesture Handler pan; thresholds unchanged |
| `--m-top`, `--m-bottom`, `--m-tabs` | `useSafeAreaInsets()` and `useTabInset()` |
| `store.ts` state | Route params, local state or a query |
| `data.ts`, `workData.ts` | The query named in the task. Delete nothing in the prototype |
| CSS `steps(4)` | `withTiming` with `Easing.steps(4)` |

A UI task is done when: (1) iOS screenshots, Paper and Ink, were compared with the prototype at the same state; (2) loading, empty, error, offline and no-permission states were each seen on screen; (3) VoiceOver reads it in a sensible order; (4) its test passes. From A22 on the same holds for Android and TalkBack.

## Structure

```
apps/mobile/
  app.config.ts  metro.config.js  eas.json  global.css  .nvmrc
  app/                      routes, one line each into src/features
    _layout.tsx             providers, theme, lock, covers
    (tabs)/_layout.tsx      four tabs and Talk
    (tabs)/{index,chats,code,work}.tsx
    connect.tsx  deck.tsx  chat/[id].tsx  bot/[id].tsx  review/[id].tsx
    terminal/[id].tsx  remote.tsx  account/…
  modules/decision-actions/ Swift module
  scripts/tokens.ts         packages/design-tokens → src/theme/tokens.css
  src/
    api/       client.ts servers.ts queries.ts events.ts sse.ts turn.ts
    kit/       text, press, sheet, swipe-row, hold-button, segmented, snack, face, motion
    copy/      id.ts en.ts index.ts
    features/  connect office deck chat code review terminal remote talk work bots account
    system/    push.ts notification-task.ts turn-card.tsx widgets.tsx lock.ts
  test/        Maestro flows
```

---

### Task MOB-A1: Project, theme and first build

**Files:**
- Create: `apps/mobile/{package.json,app.config.ts,metro.config.js,global.css,.nvmrc,tsconfig.json,eslint.config.js,jest.config.js}`, `apps/mobile/scripts/tokens.ts`, `apps/mobile/app/_layout.tsx`, `apps/mobile/app/index.tsx`
- Test: `apps/mobile/scripts/tokens.test.ts`

**Interfaces:**
- Produces: classes `bg-surface-*`, `text-primary|secondary|tertiary|inverse|link`, `bg-accent-primary`, `text-status-*`, `bg-avatar-*`, `bg-bubble-*`; themes `light`, `dark`, `stage`; `themeCss(): string`.

- [ ] **Step 1:** `bunx create-expo-app@latest apps/mobile --template blank-typescript`, then in `apps/mobile`: `bunx expo install expo-router expo-dev-client react-native-reanimated react-native-worklets react-native-gesture-handler react-native-safe-area-context react-native-screens react-native-svg expo-splash-screen expo-system-ui jest-expo` and `bun add uniwind@1.14.1 tailwindcss@4.3.5 lucide-react-native@1.96.0`, `bun add -d @testing-library/react-native@14.1.1`. Confirm `expo-doctor` is clean.

- [ ] **Step 2: Write the failing token test**

```ts
import { themes } from '../../../packages/design-tokens/src/tokens.mjs'
import { themeCss } from './tokens'

test('every theme defines the same variables', () => {
  const css = themeCss()
  const names = (theme: string) => {
    const block = css.split(`@variant ${theme} {`)[1]!.split('}')[0]!

    return [...block.matchAll(/(--color-[a-z0-9-]+):/g)].map((m) => m[1]).sort()
  }

  expect(names('light')).toHaveLength(Object.keys(themes.light).length)
  expect(names('dark')).toEqual(names('light'))
  expect(names('stage')).toEqual(names('light'))
})

test('text tokens read as text-primary, and translucent ones keep their alpha', () => {
  expect(themeCss()).toContain('--color-primary: #191919;')
  expect(themeCss()).toContain('--color-state-hover: rgba(25, 25, 25, 0.045);')
})
```

- [ ] **Step 3: Implement**

```ts
// scripts/tokens.ts — run with `bun scripts/tokens.ts`; its output is committed
import { writeFileSync } from 'node:fs'

import { cssValue, isTranslucent, themes } from '../../../packages/design-tokens/src/tokens.mjs'

import type { Theme, TokenValue } from '../../../packages/design-tokens/src/tokens.mjs'

// Review, Terminal and Remote look the same in Paper and Ink.
const stage: Theme = {
  ...themes.dark,
  'surface.canvas': '#16151D',
  'surface.sunken': '#312F3E',
  'text.primary': '#FAF9FF',
  'text.tertiary': '#B0ACC2',
}

/** `text.primary` becomes `--color-primary`, so the class reads `text-primary` as on web. */
const variable = (name: string) => `--color-${name.replace(/^text\./, '').replaceAll('.', '-')}`
const value = (token: TokenValue) => (isTranslucent(token) ? cssValue(token) : token)

export function themeCss(): string {
  const block = (name: string, theme: Theme) =>
    `    @variant ${name} {\n${Object.entries(theme)
      .map(([token, v]) => `      ${variable(token)}: ${String(value(v))};`)
      .join('\n')}\n    }`

  return `/* Generated by scripts/tokens.ts from packages/design-tokens. */
@layer theme {
  :root {
${block('light', themes.light)}
${block('dark', themes.dark)}
${block('stage', stage)}
  }
}
`
}

if (import.meta.main) writeFileSync(new URL('../src/theme/tokens.css', import.meta.url), themeCss())
```

Export the `Theme` and `TokenValue` types from `tokens.d.mts` if they are not exported yet. Under Jest `import.meta.main` is undefined, so nothing is written.

- [ ] **Step 4: Configure**

```js
// metro.config.js
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro')

const repo = path.resolve(__dirname, '../..')
const config = getDefaultConfig(__dirname)

config.watchFolders = [path.join(repo, 'packages'), path.join(repo, 'apps/web/shared')]
// Shared files must resolve React and friends from this app.
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')]

module.exports = withUniwindConfig(config, { cssEntryFile: './global.css', extraThemes: ['stage'] })
```

```css
/* global.css */
@import 'tailwindcss';
@import 'uniwind';
@import './src/theme/tokens.css';
```

```ts
// app.config.ts
import type { ExpoConfig } from 'expo/config'

const config: ExpoConfig = {
  name: 'Ngertiin',
  slug: 'ngertiin',
  scheme: 'ngertiin',
  version: '1.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'fingerprint' },
  ios: {
    // A free Apple ID signs its own test ID, so the real one stays free for the paid team.
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'ai.ngertiin.ios',
    supportsTablet: false,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: { package: 'ai.ngertiin.android' },
  plugins: [
    'expo-router',
    ['expo-build-properties', { ios: { deploymentTarget: '17.0' }, android: { minSdkVersion: 29 } }],
  ],
}

export default config
```

Every screen locks itself to portrait except Remote.

- [ ] **Step 5:** Render one screen with a card in each theme. Run `bun test` for the token script through Jest: `bunx jest scripts/tokens.test.ts` → PASS.
- [ ] **Step 6:** Build and open the development client in the iOS simulator: `bunx expo run:ios`. Change a class, see fast refresh. Then `bunx expo export --platform android` bundles without an error. `ios/` and `android/` are generated: keep both out of Git.
- [ ] **Step 7: Commit** `feat(mobile): start the Expo app with the product tokens`

---

### Task MOB-A2: Servers, sessions and calls

**Files:**
- Create: `apps/mobile/src/api/servers.ts`, `src/api/client.ts`, `src/api/queries.ts`; Test: `src/api/servers.test.ts`, `src/api/client.test.ts`

**Interfaces:**
- Produces:

```ts
export type Server = { id: string; origin: string; name: string; user: { id: string; name: string }; teamId: string }
export function normalizeOrigin(input: string, dev?: boolean): string | null
export const servers: { list(): Server[]; active(): Server | null; add(s: Server, token: string): Promise<void>; activate(id: string): void; remove(id: string): Promise<void>; token(id: string): Promise<string | null> }
export class ApiError extends Error { status: number; code: string; details?: unknown }
export type Api = { get<T>(path: string, query?: Query): Promise<T>; send<T>(method: 'POST'|'PUT'|'PATCH'|'DELETE', path: string, body?: unknown, key?: string): Promise<T>; raw(path: string, init?: RequestInit): Promise<Response> }
export function createApi(options: { origin: string; token: () => Promise<string | null>; onSignedOut: () => void; fetch?: typeof fetch }): Api
export const keys: { conversations(server, team): QueryKey; conversation(server, id): QueryKey; devices(server, team): QueryKey; … }
```

- [ ] **Step 1: Write the failing tests**

```ts
import { ApiError, createApi } from './client'
import { normalizeOrigin } from './servers'

test.each([
  ['ngertiin.contoh.id', 'https://ngertiin.contoh.id'],
  ['https://Ngertiin.Contoh.id/teams/x?y=1', 'https://ngertiin.contoh.id'],
  ['http://ngertiin.contoh.id', null],
  ['http://192.168.1.4:5010', null],
  ['not a host', null],
])('%s → %s', (input, origin) => expect(normalizeOrigin(input)).toBe(origin))

test('a development build may use a private address', () => {
  expect(normalizeOrigin('http://192.168.1.4:5010', true)).toBe('http://192.168.1.4:5010')
  expect(normalizeOrigin('http://example.com', true)).toBeNull()
})

const respond = (status: number, body: unknown) =>
  jest.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

test('an error keeps the server code; a dead session signs out once', async () => {
  const onSignedOut = jest.fn()
  const api = (fetch: typeof globalThis.fetch) =>
    createApi({ origin: 'https://a', token: async () => 'nus_1', onSignedOut, fetch })

  await expect(api(respond(409, { error: { code: 'expired', message: 'm' } })).get('/x')).rejects.toMatchObject({ status: 409, code: 'expired' })
  expect(onSignedOut).not.toHaveBeenCalled()
  await expect(api(respond(401, { error: { code: 'unauthorized', message: 'm' } })).get('/x')).rejects.toBeInstanceOf(ApiError)
  expect(onSignedOut).toHaveBeenCalledTimes(1)
  await expect(api(respond(401, { error: { code: 'mfa_required', message: 'm' } })).get('/x')).rejects.toMatchObject({ code: 'mfa_required' })
  expect(onSignedOut).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**

```ts
// src/api/client.ts
import { fetch as expoFetch } from 'expo/fetch'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { getLocales } from 'expo-localization'

const TIMEOUT_MS = 20_000
// The server knows these two names and shows them as the device.
const CLIENT = `ngertiin-${Platform.OS}/${Constants.expoConfig?.version ?? '0'}`

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message)
  }
}

type Query = Record<string, string | number | boolean | undefined>
type Options = {
  origin: string
  token: () => Promise<string | null>
  onSignedOut: () => void
  fetch?: typeof fetch
}

export type Api = ReturnType<typeof createApi>

export function createApi({ origin, token, onSignedOut, fetch = expoFetch as typeof globalThis.fetch }: Options) {
  async function raw(path: string, init: RequestInit = {}): Promise<Response> {
    const session = await token()
    const response = await fetch(`${origin}${path}`, {
      ...init,
      headers: {
        'X-Atlas-Client': CLIENT,
        'X-Atlas-Locale': getLocales()[0]?.languageTag ?? 'en-US',
        ...(session ? { Authorization: `Bearer ${session}` } : {}),
        ...(init.headers as Record<string, string>),
      },
    })

    if (response.ok) return response
    const { error } = ((await response.json().catch(() => null)) ?? {}) as {
      error?: { code?: string; message?: string; details?: unknown }
    }
    const code = error?.code ?? 'http_error'

    // These two ask for more proof; the session itself is still good.
    if (response.status === 401 && session && code !== 'mfa_required' && code !== 'reauth_required')
      onSignedOut()
    throw new ApiError(response.status, code, error?.message ?? `HTTP ${response.status}`, error?.details)
  }

  async function json<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await raw(path, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init })

    return (response.status === 204 ? undefined : await response.json()) as T
  }

  return {
    raw,
    get<T>(path: string, query: Query = {}) {
      const search = new URLSearchParams()

      for (const [name, value] of Object.entries(query))
        if (value !== undefined) search.set(name, String(value))

      return json<T>(search.size ? `${path}?${search}` : path)
    },
    /** `key` is made when the person acts and kept on retry, so a lost reply cannot act twice. */
    send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, key?: string) {
      return json<T>(path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(key ? { 'Idempotency-Key': key } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    },
  }
}
```

`mfa_required` and `reauth_required` come from `lib/identity`. `servers.ts` keeps the list in `expo-sqlite/kv-store` and each token in SecureStore under `session.<id>` with `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`. `remove` deletes the session on the server, the token, then every cached query and outbox entry of that server, and finishes even when the server cannot be reached.

- [ ] **Step 4:** `queries.ts`: one `QueryClient` with `staleTime` 30 s, `retry` twice except for 4xx, `onlineManager` from `expo-network`, `focusManager` from `AppState`, and the persist client on kv-store: 7 days, buster = app version, keys start with the server ID. Never persist queries marked `meta: { secret: true }` (credentials, permissions).
- [ ] **Step 5: Run** → PASS. **Commit** `feat(mobile): talk to several servers with one session each`

---

### Task MOB-A3: Kit and words

**Files:**
- Create: `apps/mobile/src/kit/*` as listed in Structure, `src/copy/{id,en,index}.ts`; Test: `src/copy/copy.test.ts`, `src/kit/swipe-row.test.tsx`, `src/kit/hold-button.test.tsx`
- Port from: `kit.tsx`, `gestures.tsx`, `Segmented.tsx`, `PageFrame.tsx`, `motion.ts`

**Interfaces:**
- Produces: `T`, `Press`, `IconButton`, `BigButton`, `NavBar`, `TabHeader`, `Row`, `Heading`, `Segmented`, `Switch`, `Choice`, `SwipeRow`, `HoldButton`, `BottomSheet`, `snack.show({text, undo?})`, `SPRING = { stiffness: 420, damping: 40 }`, `copy()`.

- [ ] **Step 1: Failing tests.** `en` has exactly the keys of `id` (type `typeof id` gives most of it; the test covers functions that take arguments returning non-empty text). `SwipeRow` offers its action through `accessibilityActions`. `HoldButton` fires after 1,100 ms, not after 1,000, and not when released early (fake timers).
- [ ] **Step 2: Implement** the parts with the sizes in [Shared parts](experience.md#shared-parts). `copy/id.ts` holds the prototype's sentences word for word, grouped by screen, as `const id = { deck: { waiting: (n: number) => \`${n} menunggu kamu\`, … } }`.
- [ ] **Step 3:** A development-only `/kit` route shows every part in both themes. Compare with the prototype.
- [ ] **Step 4: Run** → PASS. **Commit** `feat(mobile): add the shared interface parts`

---

### Task MOB-A4: Faces and rooms

**Files:**
- Create: `apps/mobile/src/kit/face.tsx`, `src/kit/pixels.ts`, `src/features/office/{room.tsx,scene.ts}`; Test: `src/kit/pixels.test.ts`
- Port from: `Room.tsx`, `roomArt.tsx`

**Interfaces:**
- Consumes: `renderPixels`, `samplePose`, `resolvePixelAvatar`, `GRID` from `packages/pixel-avatar`.
- Produces: `rgba(pixels: (string | null)[]): Uint8Array`; `<Face avatar background size state />` with `state: 'still' | 'idle' | 'working'`; `<Room computer bots onBot onWake />`.

- [ ] **Step 1: Failing test**

```ts
import { rgba } from './pixels'

test('hex becomes opaque bytes and empty stays clear', () => {
  expect([...rgba(['#ff8f8f', null, '#0a0'])]).toEqual([255, 143, 143, 255, 0, 0, 0, 0, 0, 170, 0, 255])
})
```

- [ ] **Step 2: Implement**

```ts
export function rgba(pixels: (string | null)[]): Uint8Array {
  const bytes = new Uint8Array(pixels.length * 4)

  pixels.forEach((color, i) => {
    if (!color) return
    const hex = color.length === 4 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1)
    const value = Number.parseInt(hex, 16)

    bytes.set([value >> 16, (value >> 8) & 255, value & 255, 255], i * 4)
  })

  return bytes
}
```

`Face` turns the bytes into a 32×32 Skia image and draws it with nearest-neighbour sampling. Still faces are cached by recipe. Animated ones step at 12 frames per second and stop when off screen, in Low Power Mode and with reduced motion. If a palette entry is not hex, convert it in `rgba` and add it to the test.
`scene.ts` holds the boxes of `roomArt.tsx` as data; `Room` records them once into a Skia picture per theme and draws the picture.

- [ ] **Step 3:** Six moving Bots on a real iPhone: 60 frames per second while paging rooms. A22 repeats this on a mid-range Android phone.
- [ ] **Step 4: Commit** `feat(mobile): draw the Bots and their office`

---

### Task MOB-A5: Connect

**Files:**
- Create: `apps/mobile/app/connect.tsx`, `src/features/connect/{scan,address,code,ready,social}.tsx`, `src/features/connect/pair-link.ts`; Test: `src/features/connect/pair-link.test.ts`, `connect.test.tsx`
- Port from: `Connect.tsx`

**Interfaces:**
- Consumes: S1, S2, email, password, MFA and native-session routes.
- Produces: `parsePairLink(text): { origin: string; secret: string } | null`.

- [ ] **Step 1: Failing test**

```ts
import { parsePairLink } from './pair-link'

test.each([
  ['https://ngertiin.contoh.id/pair#abcDEF_-123456789012', { origin: 'https://ngertiin.contoh.id', secret: 'abcDEF_-123456789012' }],
  ['ngertiin://pair?server=https%3A%2F%2Fngertiin.contoh.id#abcDEF_-123456789012', { origin: 'https://ngertiin.contoh.id', secret: 'abcDEF_-123456789012' }],
  ['http://ngertiin.contoh.id/pair#abcDEF_-123456789012', null],
  ['https://ngertiin.contoh.id/other#abcDEF_-123456789012', null],
  ['https://ngertiin.contoh.id/pair', null],
  ['WIFI:S:home;;', null],
])('%s', (text, expected) => expect(parsePairLink(text)).toEqual(expected))
```

- [ ] **Step 2: Implement** the parser on `normalizeOrigin`, then the four steps and every row of the problem table in [Connect](experience.md#2-connect).
  - After a scan: `GET /mobile/config`, show the server, redeem, then ask "Masuk sebagai …?" with the name from the reply. "Bukan saya" deletes that session on the server and discards the token.
  - Google and Apple: `openAuthSessionAsync` with `ngertiin://google-callback`, PKCE verifier from `expo-crypto`, redeem as in [API-1](contracts.md#existing-routes-the-app-uses).
  - Clipboard is read only when the user taps "Tempel".
- [ ] **Step 3: Component test:** wrong code, expired pairing, `mfa_required`, unreachable server, camera refused.
- [ ] **Step 4:** Against the development server and against production. The simulator has no camera: open the link with `xcrun simctl openurl booted '<link>'` and paste it by hand. Scanning itself needs a real iPhone. **Commit** `feat(mobile): connect to a server by code or email`

---

### Task MOB-A6: Live data

**Files:**
- Create: `apps/mobile/src/api/sse.ts`, `src/api/events.ts`, `src/api/hooks.ts`; Test: `src/api/sse.test.ts`, `src/api/events.test.ts`

**Interfaces:**
- Consumes: `parseSseEvent` (`apps/web/shared/sse.ts`), `abortableSleep` (`apps/web/shared/agent-stream-recovery.ts`).
- Produces: `sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown>`; `watchTeam(api, teamId, onEvent, signal): Promise<void>`; `queriesFor(event): QueryKey[]`; hooks `useConversations`, `useDevices`, `useRoutines`, `useGoals`, `useBoards`.

- [ ] **Step 1: Failing test**

```ts
import { sseEvents } from './sse'

const stream = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })

test('events survive any split, even inside an emoji', async () => {
  const bytes = new TextEncoder().encode(': beat\n\ndata: {"t":"halo 🙂"}\n\ndata: [DONE]\n\ndata: {"t":2}\r\n\r\n')

  for (let cut = 1; cut < bytes.length; cut++) {
    const seen: unknown[] = []

    for await (const event of sseEvents(stream(bytes.slice(0, cut), bytes.slice(cut)))) seen.push(event)
    expect(seen).toEqual([{ t: 'halo 🙂' }, { t: 2 }])
  }
})
```

- [ ] **Step 2: Implement**

```ts
import { parseSseEvent } from '../../../web/shared/sse.ts'

export async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) return
      buffer += decoder.decode(value, { stream: true })
      for (let end = /\r?\n\r?\n/.exec(buffer); end; end = /\r?\n\r?\n/.exec(buffer)) {
        const event = parseSseEvent(buffer.slice(0, end.index))

        buffer = buffer.slice(end.index + end[0].length)
        if (event !== null) yield event
      }
    }
  } finally {
    // The caller stopped listening: end the request too.
    await reader.cancel().catch(() => undefined)
  }
}
```

`watchTeam` follows `apps/web/src/workspace-events.ts`: 15 s without a byte is a dead socket, retry from 0.5 s doubling to 30 s, refetch everything after a reconnect. Because heartbeats are comments or beats, reset the timer on bytes, not on parsed events; pass an `onBytes` callback. It runs only while the app is in the foreground.

- [ ] **Step 3: Test `queriesFor`:** a session event touches its conversation and the list; a board event touches its board only; `projectRegistry` touches projects. Events within 200 ms are merged into one refetch.
- [ ] **Step 4: Check the decoder in the running app** with the emoji case: React Native's `TextDecoder` is not Node's.
- [ ] **Step 5: Commit** `feat(mobile): follow the team's changes live`

---

### Task MOB-A7: Kantor

**Files:**
- Create: `apps/mobile/app/(tabs)/index.tsx`, `src/features/office/{office.tsx,rooms.ts,now.ts}`; Test: `src/features/office/rooms.test.ts`, `now.test.ts`
- Port from: `Office.tsx`, `Chrome.tsx` (top bar)

**Interfaces:**
- Consumes: `useDevices`, `useConversations`, `useRoutines`, `decisions` (A10 may land first as a stub returning an empty list).
- Produces: `rooms(devices, conversations): RoomView[]`, `nowRows(conversations, routines, now): NowRow[]`.

```ts
export type RoomView = {
  deviceId: string; name: string
  state: 'on' | 'off' | 'waking'; canWake: boolean; lastSeen?: string
  bots: { id: string; name: string; avatar: string; background?: string; state: 'working' | 'asks' | 'idle' }[]
  more: number
}
```

- [ ] **Step 1: Failing tests:** a Bot belongs to the Computer in its `runtimeId`; order is running, asking, most recent; the fourth Bot counts in `more`; a Box that is `paused` or `error` can wake, a Mac cannot; groups and archived chats never sit at a desk; a Bot with no Computer sits in a last room "Tanpa komputer". `nowRows` returns at most three, in the order run, review, routine.
- [ ] **Step 2: Implement**, then the screen from [Kantor](experience.md#3-kantor). Read the Computer from a runtime ID with the same rule as `parseLocalRuntimeId` on the server; copy that rule with its tests.
- [ ] **Step 3:** Wake a real Box: "Membangunkan…", lights on when `running`, an honest error after 90 s. **Commit** `feat(mobile): open on the office`

---

### Task MOB-A8: A turn that survives the network

**Files:**
- Create: `apps/mobile/src/api/turn.ts`, `src/features/chat/{outbox.ts,transcript.ts}`; Test: next to each

**Interfaces:**
- Produces:

```ts
export type TurnEvent = { type: string } & Record<string, unknown>
export type TurnEnd = 'complete' | 'paused' | 'stopped' | 'failed' | 'out_of_sync'
export function runTurn(options: { api: Api; body: ChatBody; resume?: boolean; onEvent: (e: TurnEvent) => void; signal: AbortSignal }): Promise<TurnEnd>
export const outbox: { add(m: Draft): void; list(sessionId: string): Draft[]; flush(send: (m: Draft) => Promise<void>): Promise<void>; remove(id: string): void }
```

The behaviour already exists in [`workspace-turn.ts`](../../apps/web/src/workspace-turn.ts) and [`transcript-window.ts`](../../apps/web/host/agent/transcript-window.ts). Read both fully first. `runTurn` is the same state machine over Bearer calls, with the timings from `apps/web/shared/agent-stream-recovery.ts`.

- [ ] **Step 1: Failing tests** with a scripted `api.raw`:
  1. A stream that ends with `atlas-turn-complete` returns `complete` after one request.
  2. A stream that breaks after three events asks again with `resume: true`, the same `streamId` and the right `resumeFrom`, and no event reaches `onEvent` twice.
  3. `202` while the server prepares is retried, not failed.
  4. `502` twice, then a stream: `complete`.
  5. `409 transcript_out_of_sync` returns `out_of_sync` with no retry.
  6. Abort stops at once and does not call the server's abort route: leaving a screen is not stopping a Bot.
- [ ] **Step 2: Implement.** `stop(streamId)` is a separate function for the stop button.
- [ ] **Step 3: Outbox tests:** a draft keeps its `streamId` across an app restart; `flush` sends in order and stops at the first network error; a 4xx marks that draft failed and continues with the next; two flushes at once send once.
- [ ] **Step 4: Implement the outbox** on kv-store, keyed by server. Attachments wait as files in the app's document folder until sent.
- [ ] **Step 5: Transcript tests:** `applyEvent(messages, event)` for text start, delta and end, tool parts, an approval request and an error. Use event samples recorded from the development server and saved in `test/fixtures/turn.jsonl`, with private text replaced.
- [ ] **Step 6: Commit** `feat(mobile): keep a reply going across a lost connection`

---

### Task MOB-A9: Chat

**Files:**
- Create: `apps/mobile/app/(tabs)/chats.tsx`, `app/chat/[id].tsx`, `src/features/chat/{list,screen,bubble,composer,run-bar,run-sheet,add-sheet,mentions}.tsx`; Test: `screen.test.tsx`, `composer.test.tsx`
- Port from: `Chats.tsx`, `Chat.tsx`, and the Run and Tambahkan parts of `Sheets.tsx`

**Interfaces:**
- Consumes: `runTurn`, `outbox`, `applyEvent`, conversations queries, mention route, file transfer routes.
- Produces: route `/chat/[id]?message=…`; `<RunSheet sessionId />`, also opened from Kantor and the Live Activity.

- [ ] **Step 1:** Spike the text renderer: stream 2,000 words with code blocks and a table through `react-native-enriched-markdown` on a real iPhone, or in the simulator until one is at hand. A22 repeats this on a mid-range Android phone. Keep it if typing stays at 60 frames per second and finished blocks do not redraw. Otherwise split finished blocks from the live one and render the live one as plain text. Record the result in the commit message.
- [ ] **Step 2: Failing tests:** send while offline shows "Menunggu koneksi" and sends once online; stop shows "Balasan dihentikan. Goal tetap berjalan." only after the server confirms; an unknown part type renders "Bagian ini belum bisa ditampilkan" instead of crashing; a failed message offers "Kirim ulang" and "Hapus".
- [ ] **Step 3: Implement** from [Chat](experience.md#6-chat). FlashList with the newest at the bottom, `keyboard-controller` for the composer, older pages with `?before`. Opening marks as read after one second on screen.
- [ ] **Step 4:** Compare with the prototype, then: background the app during a reply for a minute and return; rotate through a group with `@` mentions; attach a photo and a 20 MB file; turn on Full Access and see the confirmation.
- [ ] **Step 5: Commit** `feat(mobile): chat with Bots and groups`

---

### Task MOB-A10: One list of decisions

**Files:**
- Create: `apps/mobile/src/features/deck/{decisions.ts,held-answer.ts,use-decisions.ts}`; Test: `decisions.test.ts`, `held-answer.test.ts`

**Interfaces:**
- Consumes: `AgentConversation`, `AgentInputRequest` types; S3 `PendingPermission`; credential access list.
- Produces:

```ts
export type Decision = {
  key: string                       // 'permission:<waitId>', 'question:<id>', 'signin:<id>'
  source: 'question' | 'plan' | 'command' | 'signin' | 'secret' | 'other'
  sessionId: string
  teamId: string
  bot: { name: string; avatar?: string; background?: string }
  title: string
  detail?: string
  askedAt: number
  expiresAt?: number
  destructive: boolean
  swipe: { approve: boolean; deny: boolean; snooze: boolean }
  request?: AgentInputRequest
  permission?: PendingPermission
}
export function mergeDecisions(input: Sources, now: number): Decision[]
export function isDestructive(command: string): boolean
export function createHeldAnswer(send: (a: Answer) => Promise<void>, now?: () => number): HeldAnswer
```

- [ ] **Step 1: Failing tests**

```ts
import { isDestructive, mergeDecisions } from './decisions'
import { createHeldAnswer } from './held-answer'

test.each([
  'rm -rf build', 'psql -c "DROP TABLE users"', 'git push --force origin main', 'git push -f',
  'git reset --hard HEAD~3', 'kubectl delete pod x', 'terraform destroy', 'npm test && rm -r dist',
])('%s is destructive', (command) => expect(isDestructive(command)).toBe(true))

test.each(['npm run migrate', 'git push origin feature', 'ls confirm', 'cat drop-off.md'])(
  '%s is not', (command) => expect(isDestructive(command)).toBe(false))

const now = 1_000_000
const permission = (waitId: string, extra = {}) => ({
  waitId, kind: 'execute', title: 'Bash', command: 'npm test',
  askedAt: new Date(now - 1_000).toISOString(), expiresAt: new Date(now + 60_000).toISOString(), ...extra,
})
const chat = { sessionId: 's', teamId: 't', title: 'Aria' } as never

test('what expires first comes first, and what expired is gone', () => {
  const question = { id: 'q', status: 'open', category: 'general', question: 'Which?', askedAt: new Date(0).toISOString() }
  const list = mergeDecisions({
    conversations: [{ ...(chat as object), inputRequests: [question, { ...question, id: 'later', snoozedUntil: new Date(now + 1).toISOString() }] } as never],
    permissions: { s: [permission('w'), permission('old', { expiresAt: new Date(now - 1).toISOString() })] },
    signIns: [],
  }, now)

  expect(list.map((d) => d.key)).toEqual(['permission:w', 'question:q'])
})

test('a cut or destructive command cannot be swiped to approve, and never snoozed', () => {
  const of = (extra: object) =>
    mergeDecisions({ conversations: [chat], permissions: { s: [permission('w', extra)] }, signIns: [] }, now)[0]!

  expect(of({}).swipe).toEqual({ approve: true, deny: true, snooze: false })
  expect(of({ truncated: true }).swipe.approve).toBe(false)
  expect(of({ command: 'rm -rf /' }).swipe.approve).toBe(false)
})

test('an answer waits 3.6 s, can be undone, and leaves early when it must', async () => {
  jest.useFakeTimers()
  const send = jest.fn(async () => undefined)
  const held = createHeldAnswer(send)
  const answer = { key: 'permission:w', decision: 'approved' } as never

  held.hold(answer, undefined)
  expect(held.undo('permission:w')).toBe(true)
  await jest.advanceTimersByTimeAsync(5_000)
  expect(send).not.toHaveBeenCalled()

  held.hold(answer, undefined)
  await jest.advanceTimersByTimeAsync(3_599)
  expect(send).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(1)
  expect(send).toHaveBeenCalledTimes(1)
  expect(held.undo('permission:w')).toBe(false)

  held.hold(answer, Date.now() + 10_000)
  expect(send).toHaveBeenCalledTimes(2)
  held.hold(answer, undefined)
  await held.flush()
  expect(send).toHaveBeenCalledTimes(3)
})
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**

```ts
// Only makes approving slower. It never decides anything.
const DESTRUCTIVE =
  /(^|[\s;&|(])(rm|rmdir|shred|mkfs|dd|truncate)\s|\b(drop|truncate)\s+(table|database|schema|index|collection)\b|\bdelete\s+from\b|\b(kubectl|docker|gh|aws|gcloud|az)\b.*\b(delete|rm|terminate)\b|\bterraform\s+destroy\b|\bgit\s+push\b.*\s(--force\S*|-f)\b|\bgit\s+(reset\s+--hard|clean\s+-\S*f|branch\s+-D)\b/i

export const isDestructive = (command: string) => DESTRUCTIVE.test(command)
```

```ts
// held-answer.ts
export const HOLD_MS = 3_600
const HURRY_MS = 15_000

/** The server cannot take an answer back, so "Urungkan" works by not sending yet. */
export function createHeldAnswer(send: (answer: Answer) => Promise<void>, now = Date.now) {
  const waiting = new Map<string, { answer: Answer; timer: ReturnType<typeof setTimeout> }>()

  const release = (key: string) => {
    const held = waiting.get(key)

    if (!held) return Promise.resolve()
    clearTimeout(held.timer)
    waiting.delete(key)

    return send(held.answer)
  }

  return {
    hold(answer: Answer, expiresAt: number | undefined) {
      if (expiresAt !== undefined && expiresAt - now() < HURRY_MS) return void send(answer)
      waiting.set(answer.key, { answer, timer: setTimeout(() => void release(answer.key), HOLD_MS) })
    },
    /** False when it already left. */
    undo(key: string): boolean {
      const held = waiting.get(key)

      if (!held) return false
      clearTimeout(held.timer)

      return waiting.delete(key)
    },
    /** The app is leaving the screen; timers will not run. */
    flush: () => Promise.all([...waiting.keys()].map(release)),
  }
}
```

`useDecisions` reads the conversations list, asks `GET …/permissions` only for conversations whose `runtimeState.requests` holds an `agent-permission`, and reads credential access. While a command waits it refetches every 5 s on top of events. `send` maps an answer to its route, reports `409` as "answered elsewhere" or "expired", and on a network error puts the card back with "Belum terkirim".

- [ ] **Step 4: Run** → PASS. **Commit** `feat(mobile): gather every waiting decision`

---

### Task MOB-A11: Deck

**Files:**
- Create: `apps/mobile/app/deck.tsx`, `src/features/deck/{deck,card,bodies,actions}.tsx`; Test: `deck.test.tsx`
- Port from: `Deck.tsx`

- [ ] **Step 1: Failing tests:** each source shows the buttons in [the table](experience.md#4-keputusan-deck); offline disables every answer; `409` replaces the card with the right sentence; the accessibility actions equal the allowed swipes; website sign-in calls the biometric prompt before `approve` and stops when it fails.
- [ ] **Step 2: Implement.** The pan gesture runs on the UI thread. A single haptic fires when a threshold is crossed and again when it is uncrossed. The countdown updates each second and turns red under a minute.
- [ ] **Step 3:** On a phone: answer a real command, a question with choices, a plan and a website sign-in. Answer one of them on the web while its card is open.
- [ ] **Step 4: Commit** `feat(mobile): answer decisions by swiping`

---

### Task MOB-A12: Shell and wave 1 check

**Files:**
- Create: `apps/mobile/app/(tabs)/_layout.tsx`, `src/features/shell/{tab-bar,server-sheet,lock-gate,offline,update-gate}.tsx`, `src/system/lock.ts`; Test: `lock.test.ts`, `test/wave-1.yaml`
- Port from: `Chrome.tsx`, `Phone.tsx`, server part of `Sheets.tsx`

- [ ] **Step 1:** Tab bar with `expo-router/ui` (`Tabs`, `TabSlot`, `TabList`, `TabTrigger`), Talk placed as in [Navigation](experience.md#navigation). Until A19 the button opens Tugas baru.
- [ ] **Step 2: Lock test and code:** asks after 60 s away, covers the screen in the app switcher at once, falls back to the phone's passcode, and never blocks when biometrics are not set up. Android uses `FLAG_SECURE` only while locked.
- [ ] **Step 3:** Update gate: below `minimumApp` or a higher `contract` shows one screen with a store button; the user can still switch servers.
- [ ] **Step 4:** Maestro flow `wave-1.yaml`: connect by email code (development inbox), open the office, open a chat, send, answer a card, switch servers, sign out.
- [ ] **Step 5:** Run the wave 1 exit check from the [delivery sequence](../ngertiin-mobile.md#delivery-sequence) on iOS. **Commit** `feat(mobile): complete the first usable app`

---

### Task MOB-A16: Code and review

**Files:**
- Create: `apps/mobile/app/(tabs)/code.tsx`, `app/review/[id].tsx`, `src/features/code/{groups.ts,list.tsx}`, `src/features/review/{patch.ts,pages.tsx,hunk.tsx,done.tsx,ship.ts,ship-sheet.tsx}`; Test: `groups.test.ts`, `patch.test.ts`, `ship.test.ts`
- Port from: `Code.tsx`, `Review.tsx`, Ship part of `Sheets.tsx`

**Interfaces:**
- Produces:

```ts
export type Hunk = { path: string; about: string; start: number; lines: { kind: 'add' | 'del' | 'same'; text: string; line: number }[] }
export function parsePatch(path: string, patch: string): Hunk[]
export function groupTasks(conversations, now): { ready: Task[]; running: Task[]; snoozed: Task[]; done: Task[] }
export function ship(steps: ShipDeps, input: ShipInput, onStep: (s: 'commit' | 'push' | 'pull') => void): Promise<{ url?: string }>
```

- [ ] **Step 1: Failing patch test**

```ts
import { parsePatch } from './patch'

const patch = `diff --git a/src/login.ts b/src/login.ts
index 111..222 100644
--- a/src/login.ts
+++ b/src/login.ts
@@ -10,3 +10,4 @@ export function login() {
 const a = 1
-const b = 2
+const b = 3
+-- not a header
 return a
@@ -40 +41 @@
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`

test('hunks keep new line numbers and take their name from the header', () => {
  const [first, second] = parsePatch('src/login.ts', patch)

  expect(first).toMatchObject({ path: 'src/login.ts', about: 'export function login() {', start: 10 })
  expect(first!.lines.map((l) => [l.kind, l.line, l.text])).toEqual([
    ['same', 10, 'const a = 1'],
    ['del', 11, 'const b = 2'],
    ['add', 11, 'const b = 3'],
    ['add', 12, '-- not a header'],
    ['same', 13, 'return a'],
  ])
  expect(second).toMatchObject({ about: '', start: 41 })
  expect(second!.lines).toHaveLength(2)
})
```

- [ ] **Step 2: Implement**

```ts
const HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/

export function parsePatch(path: string, patch: string): Hunk[] {
  const hunks: Hunk[] = []
  let before = 0
  let after = 0

  for (const row of patch.split('\n')) {
    const header = HEADER.exec(row)

    if (header) {
      before = Number(header[1])
      after = Number(header[2])
      hunks.push({ path, about: header[3]!.trim(), start: after, lines: [] })
      continue
    }
    const lines = hunks.at(-1)?.lines
    const text = row.slice(1)

    // File headers come before the first hunk, so they are skipped here.
    if (!lines) continue
    if (row.startsWith('+')) lines.push({ kind: 'add', text, line: after++ })
    else if (row.startsWith('-')) lines.push({ kind: 'del', text, line: before++ })
    else if (row.startsWith(' ')) {
      lines.push({ kind: 'same', text, line: after++ })
      before++
    }
  }

  return hunks
}
```

The test expects a removed line to carry its old number: `const b = 2` was line 11 before the change.

- [ ] **Step 3: `groupTasks` tests:** a running Task is never "ready"; ready means idle, unread activity, not settled, not snoozed; a snooze that ended returns to its group; a settled Task is done.
- [ ] **Step 4: `ship` tests:** commit runs once with a kept `operationId`; a failed pull request after a good commit does not commit again on retry; `409` on the revision reloads the diff and says "Kode berubah sejak kamu membacanya."
- [ ] **Step 5: Screens** from [Code](experience.md#7-code). Load file patches as pages approach (two ahead). Comments live in kv-store per Task and revision until sent, then go out as one message: file, line, quoted line, comment.
- [ ] **Step 6:** Review a real change with at least seven hunks, a new file, a deleted file, a binary file and one over 256 KB. **Commit** `feat(mobile): review and ship a Code Task`

---

### Task MOB-A17: Task terminal

**Files:**
- Create: `apps/mobile/app/terminal/[id].tsx`, `src/features/terminal/{screen.tsx,view.dom.tsx,keys.ts,session.ts}`; Test: `keys.test.ts`, `session.test.ts`
- Port from: `Terminal.tsx`

**Interfaces:**
- Consumes: the frames in [API-9](contracts.md#api-9-screen-and-terminal).
- Produces: `encodeKey(key: string, ctrl: boolean): string`; `createFrames(sequence?: number)` with `read(raw): { event?: TerminalEvent; reply?: string }` and `sequence`.

- [ ] **Step 1: Failing tests**

```ts
import { encodeKey } from './keys'
import { createFrames } from './session'

test.each([
  ['esc', false, '\x1b'], ['tab', false, '\t'], ['up', false, '\x1b[A'],
  ['c', true, '\x03'], ['C', true, '\x03'], ['/', true, '\x1f'], ['halo', false, 'halo'], ['é', true, 'é'],
])('%s with ctrl %s', (key, ctrl, bytes) => expect(encodeKey(key, ctrl)).toBe(bytes))

const frame = (value: object) => JSON.stringify(value)

test('replayed output is confirmed but not shown twice', () => {
  const frames = createFrames(4)
  const ack = (sequence: number) => frame({ type: 'ack', sequence })

  expect(frames.read(frame({ type: 'data', sequence: 4, data: 'YQ==' }))).toEqual({ reply: ack(4) })
  expect(frames.read(frame({ type: 'data', sequence: 5, data: 'Yg==' }))).toEqual({
    event: { type: 'output', base64: 'Yg==' }, reply: ack(5),
  })
  expect(frames.sequence).toBe(5)
})

test('every ending says why', () => {
  const frames = createFrames()

  expect(frames.read(frame({ type: 'exit', code: 1 })).event).toEqual({ type: 'ended', reason: 'exit', code: 1 })
  expect(frames.read(frame({ type: 'expired' })).event).toEqual({ type: 'ended', reason: 'expired' })
  expect(frames.read(frame({ type: 'busy' })).event).toEqual({ type: 'ended', reason: 'busy' })
  expect(frames.read(frame({ type: 'new-thing' }))).toEqual({})
})
```

- [ ] **Step 2: Run** `bunx jest src/features/terminal` → FAIL, modules not found.
- [ ] **Step 3: Implement**

```ts
// session.ts
export type TerminalEvent =
  | { type: 'ready'; label: string }
  | { type: 'output'; base64: string }
  | { type: 'gap' }
  | { type: 'ended'; reason: 'exit' | 'expired' | 'busy' | 'error'; code?: number; message?: string }

/** Reads the server's frames. `sequence` goes into `after` when the app attaches again. */
export function createFrames(sequence = 0) {
  return {
    get sequence() {
      return sequence
    },
    read(raw: string): { event?: TerminalEvent; reply?: string } {
      const frame = JSON.parse(raw) as {
        type: string; sequence?: number; data?: string; label?: string; code?: number; message?: string
      }

      switch (frame.type) {
        case 'ready':
          return { event: { type: 'ready', label: frame.label ?? '' } }
        case 'data': {
          const next = frame.sequence!
          const reply = JSON.stringify({ type: 'ack', sequence: next })

          if (next <= sequence) return { reply }
          sequence = next

          return { event: { type: 'output', base64: frame.data! }, reply }
        }
        case 'gap':
          return { event: { type: 'gap' } }
        case 'exit':
          return { event: { type: 'ended', reason: 'exit', code: frame.code ?? -1 } }
        case 'expired':
        case 'busy':
          return { event: { type: 'ended', reason: frame.type } }
        case 'error':
          return { event: { type: 'ended', reason: 'error', message: frame.message } }
        default:
          return {}
      }
    },
  }
}
```


```ts
const NAMED: Record<string, string> = { esc: '\x1b', tab: '\t', up: '\x1b[A', enter: '\r', backspace: '\x7f' }

export function encodeKey(key: string, ctrl: boolean): string {
  if (NAMED[key]) return NAMED[key]
  if (!ctrl || key.length !== 1) return key
  if (key === '/') return '\x1f'

  return /[a-z@[\\\]^_]/i.test(key) ? String.fromCharCode(key.toUpperCase().charCodeAt(0) & 31) : key
}
```

- [ ] **Step 4:** Screen: the socket belongs to React Native with the `Authorization` header. Output goes as base64 to xterm in the DOM component through its ref; xterm takes the bytes, so a character split over two frames stays whole. Input comes back as a prop call and is split at 16 KB. On return from the background attach again with the same `terminalId` and `after`. `expired` offers a new shell.
- [ ] **Step 5:** Run a test suite, `vim`, and a command with 5,000 lines. **Commit** `feat(mobile): use a Task's terminal`

---

### Task MOB-A18: Remote screen

**Files:**
- Create: `apps/mobile/app/remote.tsx`, `src/features/remote/{socket.ts,rfb-input.ts,trackpad.ts,screen.dom.tsx,screen.tsx}`; Test: `rfb-input.test.ts`, `trackpad.test.ts`, `socket.test.ts`
- Port from: `Remote.tsx`

**Interfaces:**
- Consumes: desktop open and stream routes. The channel class in web (`IpcVncChannel`) shows the frame rules.
- Produces: `pointerEvent(x, y, buttons): Uint8Array`, `keyEvent(keysym, down): Uint8Array`, `keysym(char): number`, `createPointer(size)`.

Design: React Native owns the socket. noVNC in a DOM component only decodes and draws, always `viewOnly`. Pointer and keyboard messages are built in React Native and sent on the same socket. So gestures stay native, and the session token never enters a web view.

- [ ] **Step 1: Prove the pipe.** A bare screen that opens a Box's desktop: `new WebSocket(url, undefined, { headers: { Authorization } })`, frames as base64 text into the DOM component. Measure frames per second and delay at 1080p on a real iPhone, or in the simulator until one is at hand. Below 10 frames per second or above 300 ms on Wi-Fi: stop and build the ticket fallback from [Risks](../ngertiin-mobile.md#risks).
- [ ] **Step 2: Failing tests**

```ts
import { keyEvent, keysym, pointerEvent } from './rfb-input'
import { createPointer } from './trackpad'

test('RFB messages have the exact bytes', () => {
  expect([...pointerEvent(300, 5, 1)]).toEqual([5, 1, 1, 44, 0, 5])
  expect([...keyEvent(0xff0d, true)]).toEqual([4, 1, 0, 0, 0, 0, 0xff, 0x0d])
  expect(keysym('a')).toBe(0x61)
  expect(keysym('é')).toBe(0xe9)
  expect(keysym('🙂')).toBe(0x01000000 + 0x1f642)
  expect(keysym('\n')).toBe(0xff0d)
})

test('the pointer moves by gain, stays on the screen, and a small move is a click', () => {
  const pointer = createPointer({ width: 100, height: 50 })

  expect(pointer.move(10, 0)).toEqual({ x: 61, y: 25 })
  expect(pointer.move(500, 500)).toEqual({ x: 99, y: 49 })
  expect(pointer.isTap(3, 4)).toBe(true)
  expect(pointer.isTap(6, 0)).toBe(false)
})
```

- [ ] **Step 3: Implement**

```ts
// rfb-input.ts
export function pointerEvent(x: number, y: number, buttons: number): Uint8Array {
  return Uint8Array.of(5, buttons, x >> 8, x & 255, y >> 8, y & 255)
}

export function keyEvent(sym: number, down: boolean): Uint8Array {
  return Uint8Array.of(4, down ? 1 : 0, 0, 0, sym >>> 24, (sym >> 16) & 255, (sym >> 8) & 255, sym & 255)
}

const SPECIAL: Record<string, number> = { '\n': 0xff0d, '\t': 0xff09, '\b': 0xff08, '\x1b': 0xff1b }

/** X11: Latin-1 as it is, anything else as Unicode above 0x01000000. */
export function keysym(char: string): number {
  const code = char.codePointAt(0)!

  return SPECIAL[char] ?? (code <= 0xff ? code : 0x01000000 + code)
}
```

```ts
// trackpad.ts
const GAIN = 1.1
const TAP = 6
const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max - 1)

export function createPointer(size: { width: number; height: number }) {
  let x = size.width / 2
  let y = size.height / 2

  return {
    move(dx: number, dy: number) {
      x = clamp(x + dx * GAIN, size.width)
      y = clamp(y + dy * GAIN, size.height)

      return { x: Math.round(x), y: Math.round(y) }
    },
    isTap: (dx: number, dy: number) => Math.hypot(dx, dy) < TAP,
  }
}
```

- [ ] **Step 4: Socket tests:** no input is sent before the server answers `human`; no answer in 5 s closes the socket, as on web; `busy` returns to watching with its sentence; leaving the screen or the background closes the socket, which gives control back; close codes 1008, 1009, 1011 and 1013 map to one sentence each.
- [ ] **Step 5: Screen** from [Remote](experience.md#8-layar-komputer-remote). At most 30 pointer messages per second, always with the last position on release.
- [ ] **Step 6:** Box and Mac: click, drag, scroll, right click, type a password with symbols, rotate, take a phone call in the middle. **Commit** `feat(mobile): watch and control a Computer`

---

### Task MOB-A19: Talk

**Files:**
- Create: `apps/mobile/src/features/talk/{button,overlay,task-sheet}.tsx`, `aim.ts`, `listen.ts`; Test: `aim.test.ts`, `listen.test.ts`
- Port from: `Talk.tsx`, Tugas baru part of `Sheets.tsx`

**Interfaces:**
- Consumes: `expo-speech-recognition`, `runTurn`, `outbox`.
- Produces: `aimAt(dx, dy): number | null`; `cancels(dx, dy, width): boolean`.

- [ ] **Step 1: Failing test**

```ts
import { aimAt, SEATS } from './aim'

test('a finger on a face aims at it, and between faces at none', () => {
  SEATS.forEach(([x, y], i) => expect(aimAt(x, y)).toBe(i))
  expect(aimAt(0, 0)).toBeNull()
  expect(aimAt(0, -208 - 68 * 0.85 - 1)).toBeNull()
})
```

- [ ] **Step 2: Implement**

```ts
export const SEATS = [[-138, -96], [-80, -176], [0, -208], [80, -176], [138, -96]] as const
const REACH = 68 * 0.85

/** The nearest face within reach of a finger, measured from the Talk button. */
export function aimAt(dx: number, dy: number): number | null {
  'worklet'
  let best: number | null = null
  let distance = REACH

  for (let i = 0; i < SEATS.length; i++) {
    const away = Math.hypot(dx - SEATS[i]![0], dy - SEATS[i]![1])

    if (away <= distance) {
      best = i
      distance = away
    }
  }

  return best
}
```

- [ ] **Step 3: `listen.ts`** with `interimResults: true`, the app's language, and Bot names as `contextualStrings`. On-device recognition on iOS when the language supports it; on Android when its model is installed. Tests with a fake recognizer: release waits up to 800 ms for the final text; no text sends nothing; an error keeps what was heard and opens the task sheet with it; the audio session is released every time.
- [ ] **Step 4: Overlay** from [Talk](experience.md#5-bicara-talk). The start animation must not wait for the recognizer: if speech starts later than 300 ms, show "Sebentar…" so the first words are not lost silently.
- [ ] **Step 5:** Test Indonesian and English, a noisy room, music playing, a Bluetooth headset, and permission refused. Sending goes through the outbox, so it also works offline. **Commit** `feat(mobile): give a Bot a task by voice`

---

### Task MOB-A20: Everything else

Six independent parts. Each has its own commit, its own query hooks in `src/features/<name>/queries.ts`, and follows [How to port a prototype screen](#how-to-port-a-prototype-screen). Tests cover the listed logic.

- [ ] **A20a. Kerja: Hari ini.** `Work.tsx` → `src/features/work/today.tsx`, `timeline.ts`. Test `timeline(routines, history, now)`: past runs from history, future from `nextRunAt`, the now-line between them, a paused Routine only in the future, a missed run marked, times in the phone's zone across midnight and a clock change. Pause uses `PATCH enabled`; run now uses `test-fire`. Commit `feat(mobile): show the day's Routines`.
- [ ] **A20b. Kerja: Board and Goals.** `board.tsx`, `ticket-sheet.tsx`, `goals.tsx`. Test: a moved card returns to its column with a sentence when the server answers `409`; lift works with the bar and with the ticket sheet; stopping a Goal sends `expected_revision`. Commit `feat(mobile): move work on the Board`.
- [ ] **A20c. Bots.** `BotPages.tsx` → `src/features/bots`. Test: shuffle makes a valid recipe (`parsePixelAvatar(encodePixelAvatar(x))` equals `x`); create sends name, avatar and Computer once on a double tap. Commit `feat(mobile): create and tune a Bot`.
- [ ] **A20d. Computers and Marketplace.** `Lists.tsx` → `src/features/account/{computers,market}.tsx`. Connecting an app opens the provider in an auth session and refreshes on return. Test: a Mac has no "Bangunkan"; "Layar" shows only when the Computer reports a desktop and access allows it. Commit `feat(mobile): manage Computers and apps`.
- [ ] **A20e. Library.** Files, Memori, Login & browser, Pemakaian, Anggota, Audit, Keamanan. Delete memory with undo through `restore`. Test: the roles table (Viewer, Editor, Administrator) hides the right actions; a usage meter without a limit shows no bar. Commit `feat(mobile): open the workspace library`.
- [ ] **A20f. Search and sharing in.** Cari over chats, Bots and Tasks; recent searches on the phone. Accept a shared text, link or file from another app and let the user pick a Bot. If share-in needs a second app extension, ship search first and record share-in as its own task. Commit `feat(mobile): find a chat, Bot or Task`.

Akun has no "Notifikasi" row yet; A13 adds it with its page. For all six: "Buka di web" opens `<webUrl>/…` in a browser sheet for anything in the feature map's last row.

---

### Task MOB-A22: Android

Everything so far ran only on iOS. This task makes the same app right on Android before notifications build on it. No Firebase is needed yet.

**Files:**
- Create: `apps/mobile/eas.json` (profile `development`, `android.buildType: "apk"`)
- Modify: only what the checks below find

- [ ] **Step 1: Build.** `eas login` is the owner's. Then `bunx eas-cli build --platform android --profile development`, install the APK from its link on a real phone, and connect it to the development server.
- [ ] **Step 2: Measure before fixing**, on a mid-range phone: six moving Bots while paging rooms (A4), the 2,000-word reply (A9), a 1080p Box (A18). If the text renderer misses 60 frames per second, take the fallback from A9 on both systems.
- [ ] **Step 3: Look.** Every screen against the Android side of the prototype, Paper and Ink: page transition, tab bar, sheets, switches, segments, edge-to-edge bars, three-button and gesture navigation.
- [ ] **Step 4: Behaviour that differs.** The back gesture closes a sheet, then the page, then the app; the keyboard moves the composer frame by frame; `FLAG_SECURE` covers the app only while locked; the UTF-8 emoji case from A6; Talk with and without the on-device speech model; camera, file and microphone permission refused twice; a turn resumes after Android killed the app.
- [ ] **Step 5:** TalkBack answers a card, sends a message and reviews a hunk without a drag. Largest text size.
- [ ] **Step 6:** Run the Maestro flows and the exit checks of waves 1 to 4 on the phone. After every fix run the iOS flow again. **Commit** each fix alone, then `feat(mobile): run the same app on Android`

---

### Task MOB-A13: Notifications

**Files:**
- Create: `apps/mobile/src/system/{push.ts,notification-task.ts,routes.ts}`, `app/account/notifications.tsx`; Test: `routes.test.ts`, `notification-task.test.ts`
- Modify: `app.config.ts` (`expo-notifications` plugin, icon, colour, `android.googleServicesFile: process.env.GOOGLE_SERVICES_JSON`), the app entry file (the task must be defined at module level), `src/api/servers.ts` (`remove`), the Akun list from A20 (row "Notifikasi")

**Interfaces:**
- Consumes: S5 payloads, `PUT /push/devices`.
- Produces: `readPush(content): PushData | null`; `destination(data): Href`; `registerPush(server): Promise<'on' | 'refused' | 'unsupported'>`.

- [ ] **Step 1: Failing tests:** `readPush` accepts the iOS payload (fields at the top level) and the Android one (`body` as JSON) and rejects a server the app is not signed in to; a decision opens `/deck?key=permission:w-1`; a finished turn opens its chat; a push for another server switches to it first; `kind: "badge"` and `kind: "activity"` never show an alert; `remove(server)` sends `DELETE /push/devices/:token` before it ends the session, and still finishes when that call fails.
- [ ] **Step 2: Implement.** Ask for permission after the first answered decision or sent task, not at launch: "Mau dikabari saat Bot menunggu kamu?". Register raw device tokens (`getDevicePushTokenAsync`) with each server whose config says push is available. Refresh on token change and at most daily. Create the three channels from [API-7](contracts.md#alert-payload-extend--mob-s5) and the categories:

```ts
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

import { copy } from '../copy'

// iOS sends an approval after Face ID without opening the app. Android has no such check
// for a button, so there the app opens and asks.
const stay = { opensAppToForeground: false }
const open = { opensAppToForeground: true }

export async function registerCategories() {
  const words = copy().push
  const reply = { submitButtonTitle: words.send, placeholder: words.replyHint }

  await Notifications.setNotificationCategoryAsync('NGERTIIN_PERMISSION', [
    { identifier: 'deny', buttonTitle: words.deny, options: { ...stay, isDestructive: true } },
    {
      identifier: 'approve',
      buttonTitle: words.approveOnce,
      options: Platform.OS === 'ios' ? { ...stay, isAuthenticationRequired: true } : open,
    },
  ])
  await Notifications.setNotificationCategoryAsync('NGERTIIN_QUESTION', [
    { identifier: 'reply', buttonTitle: words.reply, textInput: reply, options: stay },
  ])
  await Notifications.setNotificationCategoryAsync('REPLY', [
    { identifier: 'open-reply', buttonTitle: words.reply, options: open },
  ])
}
```

  `open-reply` goes to `/chat/<id>?compose=1`, which puts the cursor in the message field.
- [ ] **Step 3:** In the foreground, a push for the open chat shows nothing; others show the snack.
- [ ] **Step 4:** Watch the conversation (`PUT …/watch`) when the user sends the first message in it, since only watchers receive pushes.
- [ ] **Step 5:** Real phones, app killed: tap opens the right card on the right server. **Commit** `feat(mobile): notify and open the right place`

---

### Task MOB-A14: Answer without opening the app

**Files:**
- Create: `apps/mobile/modules/decision-actions/{expo-module.config.json,index.ts,ios/DecisionActions.podspec,ios/DecisionActionsModule.swift,ios/DecisionActionsSubscriber.swift}`, `src/system/answer.ts`; Test: `src/system/answer.test.ts`
- Modify: `src/system/notification-task.ts`

**Interfaces:**
- Consumes: S6 `POST /push/answers`; `decision.answerToken` and `server` from the payload.
- Produces: action IDs `approve`, `deny`, `reply`; `answerFromNotification(response, origins, fetch): Promise<'sent' | 'expired' | 'failed' | 'open-app'>`; native `setOrigins(origins: string[])`.

Which side answers:

| | Tolak, Balas (question) | Izinkan sekali |
| --- | --- | --- |
| iOS | Swift module, app stays closed | Swift module after unlock (`isAuthenticationRequired: true`, `opensAppToForeground: false`) |
| Android | The notification task, app stays closed | Opens the app (`opensAppToForeground: true`), which shows the card and sends after unlock |

`expo-notifications` documents that with `opensAppToForeground: false` JavaScript listeners do not run on iOS when the app was killed. The Swift module joins the public `NotificationCenterManager` instead, and iOS starts the app process for it.

- [ ] **Step 1: Failing tests** for the Android path: deny posts `{token, decision: 'rejected'}` to the payload's origin; an origin the app does not know posts nothing; `410` replaces the notification with "Sudah dijawab"; a network failure shows "Belum terkirim. Buka Ngertiin."; approve returns `open-app` and posts nothing; no token returns `open-app`.
- [ ] **Step 2: Implement `answer.ts`**, called from the notification task when the payload has an `actionIdentifier`.
- [ ] **Step 3: Implement the Swift side**

```swift
import ExpoModulesCore
import ExpoNotifications
import UserNotifications

/// Answers a decision from its notification. iOS starts the app's process for a button
/// that does not open the app, but React may never load, so this does not depend on it.
public final class DecisionActionsSubscriber: ExpoAppDelegateSubscriber, NotificationDelegate {
  static let originsKey = "ngertiin.origins"

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    NotificationCenterManager.shared.addDelegate(self)
    return true
  }

  public func didReceive(
    _ response: UNNotificationResponse, completionHandler: @escaping () -> Void
  ) -> Bool {
    let request = response.notification.request
    let info = request.content.userInfo
    var body: [String: String]

    switch response.actionIdentifier {
    case "approve": body = ["decision": "approved"]
    case "deny": body = ["decision": "rejected"]
    case "reply":
      guard let text = (response as? UNTextInputNotificationResponse)?.userText else { return false }
      body = ["text": text]
    default: return false
    }
    let known = UserDefaults.standard.stringArray(forKey: Self.originsKey) ?? []

    guard
      let server = info["server"] as? String, known.contains(server),
      let token = (info["decision"] as? [String: Any])?["answerToken"] as? String,
      let url = URL(string: "\(server)/push/answers")
    else { return false }

    body["token"] = token
    var call = URLRequest(url: url, timeoutInterval: 15)
    call.httpMethod = "POST"
    call.setValue("application/json", forHTTPHeaderField: "Content-Type")
    call.httpBody = try? JSONSerialization.data(withJSONObject: body)

    URLSession.shared.dataTask(with: call) { _, reply, _ in
      let status = (reply as? HTTPURLResponse)?.statusCode ?? 0
      self.show(result: status, for: response.actionIdentifier, replacing: request) {
        completionHandler()
      }
    }.resume()
    return true
  }

  /// The person must learn whether it arrived: a lost answer looks the same as a sent one.
  private func show(
    result status: Int, for action: String, replacing request: UNNotificationRequest,
    done: @escaping () -> Void
  ) {
    let content = UNMutableNotificationContent()
    content.title = request.content.title
    content.threadIdentifier = request.content.threadIdentifier
    content.userInfo = request.content.userInfo.filter { $0.key as? String != "decision" }
    switch status {
    case 200: content.body = NSLocalizedString("answered.\(action)", bundle: .main, comment: "")
    case 410: content.body = NSLocalizedString("answered.elsewhere", bundle: .main, comment: "")
    default: content.body = NSLocalizedString("answered.failed", bundle: .main, comment: "")
    }
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: request.identifier, content: content, trigger: nil)
    ) { _ in done() }
  }
}
```

  `DecisionActionsModule.swift` exposes one function, `setOrigins`, that writes the list to `UserDefaults`. `expo-module.config.json` lists the module and `"appDelegateSubscribers": ["DecisionActionsSubscriber"]` under `apple`; confirm the key in the Expo Modules documentation. The localized strings come from the config's `locales`.

- [ ] **Step 4:** Setting "Jawab dari layar kunci" on the notifications page; it registers again with `lockScreenAnswers`.
- [ ] **Step 5:** Real phones, app force-closed: deny; approve on iOS while locked (Face ID first); reply to a question; in flight mode see "Belum terkirim"; answer on the web first and see "Sudah dijawab". **Commit** `feat(mobile): answer from the lock screen`

---

### Task MOB-A15: Live Activity, Android card and widgets

**Files:**
- Create: `apps/mobile/src/system/{turn-activity.tsx,turn-notification.tsx,widgets.tsx,card.ts,snapshot.ts}`; Test: `card.test.ts`
- Modify: `app.config.ts`, `notification-task.ts`

**Interfaces:**
- Consumes: S7 state (`TurnCard`), `PUT /push/live-activities`, push-to-start token.
- Produces: `readCard(json): TurnCard | null`; `activityText(step, copy)`; `saveSnapshot(rooms, waiting, nextRoutine)`.

- [ ] **Step 1: Configure**

```ts
['expo-widgets', {
  enablePushNotifications: true,
  frequentUpdates: true,
  enableAndroid: true,
  widgets: [
    { name: 'Office', displayName: 'Kantor', description: 'Bot yang sedang bekerja',
      ios: { supportedFamilies: ['systemMedium'] },
      android: { targetCellWidth: 4, targetCellHeight: 2 } },
    { name: 'Waiting', displayName: 'Menunggu kamu', description: 'Keputusan yang menunggu',
      ios: { supportedFamilies: ['systemSmall', 'accessoryCircular', 'accessoryInline'] },
      android: { targetCellWidth: 2, targetCellHeight: 2 } },
    { name: 'Talk', displayName: 'Bicara ke Bot', description: 'Beri tugas dengan suara',
      ios: { supportedFamilies: ['systemSmall'] },
      android: { targetCellWidth: 2, targetCellHeight: 2 } },
  ],
}]
```

- [ ] **Step 2: Spike first.** One Live Activity with a title and a timer, started by a push from S7 with the app killed, and one Android card updated by a data message. If either fails on a real phone, take the fallback in [Risks](../ngertiin-mobile.md#risks) before writing more.

- [ ] **Step 3: Live Activity**

```tsx
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import { font, foregroundStyle, frame, lineLimit, padding, resizable, widgetURL } from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity } from 'expo-widgets'

import type { TurnCard } from './card'

// Runs in the widget process, also when a push starts it with the app closed.
// Everything it needs is in its props or inside this function.
const TurnActivity = (props: TurnCard) => {
  'widget'
  const words = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('id')
    ? { think: 'Sedang berpikir', read: 'Membaca berkas', edit: 'Mengubah berkas', execute: 'Menjalankan perintah',
        search: 'Mencari', fetch: 'Membuka halaman', other: 'Sedang bekerja', approval: 'Menunggu izin kamu',
        done: 'Selesai', stopped: 'Dihentikan', unavailable: 'Tidak terhubung', more: (n: number) => `+${n} lagi` }
    : { think: 'Thinking', read: 'Reading files', edit: 'Editing files', execute: 'Running a command',
        search: 'Searching', fetch: 'Opening a page', other: 'Working', approval: 'Waiting for you',
        done: 'Done', stopped: 'Stopped', unavailable: 'Not connected', more: (n: number) => `+${n} more` }
  const [first, ...rest] = props.sessions
  const accent = foregroundStyle('#FF826D')
  const line = (session?: TurnCard['sessions'][number]) =>
    !session ? '' : session.phase === 'running' ? words[session.activity] : words[session.phase]
  const face = (size: number) =>
    first?.face ? <Image uiImage={first.face} modifiers={[resizable(), frame({ width: size, height: size })]} /> : <Spacer />
  const elapsed = (size: number) => {
    const style = [font({ size, weight: 'semibold' }), accent]

    if (first?.phase === 'approval') return <Text modifiers={style}>?</Text>
    if (first?.phase !== 'running') return <Text modifiers={style}>{first?.phase === 'done' ? '✓' : '–'}</Text>

    return <Text date={new Date(first.startedAt * 1000)} dateStyle="timer" modifiers={style} />
  }
  const card = (
    <VStack alignment="leading" spacing={8}>
      <HStack spacing={12}>
        {face(56)}
        <VStack alignment="leading">
          <Text modifiers={[font({ size: 17, weight: 'semibold' }), lineLimit(1)]}>{first?.title || 'Ngertiin'}</Text>
          <Text modifiers={[font({ size: 15 }), lineLimit(1)]}>{line(first)}</Text>
        </VStack>
        <Spacer />
        {elapsed(25)}
      </HStack>
      {rest.map((session) => (
        <Text key={session.id} modifiers={[font({ size: 13 }), lineLimit(1)]}>{`${session.title} · ${line(session)}`}</Text>
      ))}
      {props.more ? <Text modifiers={[font({ size: 13 })]}>{words.more(props.more)}</Text> : null}
    </VStack>
  )
  const open = widgetURL(`ngertiin://chat/${first?.id ?? ''}?run=1`)

  return {
    banner: <HStack modifiers={[padding({ all: 16 }), open]}>{card}</HStack>,
    compactLeading: face(26),
    compactTrailing: elapsed(14),
    minimal: face(22),
    expandedCenter: <HStack modifiers={[open]}>{card}</HStack>,
  }
}

export const turnActivity = createLiveActivity('TurnActivity', TurnActivity)
```

  The spike in Step 2 must also show the timer, the face and Indonesian words on a card that a push started with the app closed.
  Unlike the prototype there is no "Buka" button: the whole card opens the Run sheet.

- [ ] **Step 4: Android card** with `createCustomNotification('TurnNotification', …)` posted with `{ id: 'turn', channelId: 'running', ongoing: true }` from the notification task. Android widgets read images only from files, so save `face` to `widgetsDirectory` first and pass its file URI. Words come from `copy()`, because this runs in the app's own JavaScript; cancel when `active` is 0. If the user swiped it away, do not post it again until a new run starts.
- [ ] **Step 5: Widgets** draw only `snapshot.ts` data: names, states, counts, next Routine time. Faces are PNG files the app wrote to `widgetsDirectory` with Skia's `encodeToBytes`. No message text, no commands. Data older than 30 minutes shows its time.
- [ ] **Step 6: `card.ts`**, used by the notification task and by widgets. Test first:

```ts
import { readCard } from './card'

const session = { id: 's', teamId: 't', title: 'Rilis', phase: 'running', activity: 'edit', startedAt: 1 }
const json = (value: object) => JSON.stringify(value)

test('a card from a newer server still draws, a broken one does not', () => {
  expect(readCard(json({ sessions: [session], more: 0, active: 1 }))).toEqual({ sessions: [session], more: 0, active: 1 })
  expect(readCard(json({ sessions: [{ ...session, activity: 'dream' }], more: 0, active: 1 }))!.sessions[0]!.activity).toBe('other')
  expect(readCard(json({ sessions: [{ ...session, phase: 'paused' }], more: 0, active: 1 }))!.sessions[0]!.phase).toBe('unavailable')
  expect(readCard(json({ sessions: Array(5).fill(session), more: 1, active: 6 }))).toMatchObject({ sessions: { length: 3 }, more: 3 })
  expect(readCard('{')).toBeNull()
  expect(readCard(json({ sessions: 'x' }))).toBeNull()
})
```

```ts
const PHASES = ['running', 'approval', 'done', 'stopped', 'unavailable'] as const
const ACTIVITIES = ['think', 'read', 'edit', 'execute', 'search', 'fetch', 'other'] as const

export type TurnCard = {
  sessions: {
    id: string; teamId: string; title: string
    phase: (typeof PHASES)[number]; activity: (typeof ACTIVITIES)[number]
    startedAt: number; face?: string
  }[]
  more: number
  active: number
}

const known = <T extends string>(list: readonly T[], value: T, other: T) => (list.includes(value) ? value : other)

export function readCard(text: string): TurnCard | null {
  try {
    const card = JSON.parse(text) as TurnCard

    if (!Array.isArray(card.sessions)) return null

    return {
      sessions: card.sessions.slice(0, 3).map((s) => ({
        ...s,
        phase: known(PHASES, s.phase, 'unavailable'),
        activity: known(ACTIVITIES, s.activity, 'other'),
      })),
      more: (card.more ?? 0) + Math.max(0, card.sessions.length - 3),
      active: card.active ?? 0,
    }
  } catch {
    return null
  }
}
```

- [ ] **Step 7:** Real phones: a 10-minute run with the app killed; the wave 6 exit check. **Commit** `feat(mobile): show running work outside the app`

---

### Task MOB-A21: Release

**Files:**
- Create: `apps/mobile/test/{wave-1,wave-2,wave-4,wave-6}.yaml`, `apps/mobile/store/{id,en}.md`, `apps/mobile/README.md`
- Modify: `eas.json` from A22 (production, submit), `apps/docs` page "Mobile" when the owner asks for it

- [ ] **Step 1: Acceptance.** Walk every row of [Acceptance](../ngertiin-mobile.md#acceptance) on an iPhone, a Pixel, a Samsung and one phone with 4 GB of memory. Write the result per row in the release issue.
- [ ] **Step 2: Safety review.** Search the bundle and logs for tokens. Remove a phone's session on the web and confirm: next call signs out, buttons fail, push stops. Check that a screenshot in the app switcher is covered. Check that the cache of a removed server is gone from disk.
- [ ] **Step 3: Store needs.** Account deletion inside the app; sign-in demo account on a hosted server with sample Bots; privacy answers (email, messages, usage, no tracking); microphone, speech, camera, photo and Face ID reasons in both languages; no purchase links on iOS; Apple's current rule on third-party sign-in (D7).
- [ ] **Step 4: Updates.** `expo-updates` with a `production` channel. Only JavaScript fixes; anything native needs a new build because the runtime version is a fingerprint. The saved query cache is dropped by app version only (`buster` in `src/api/queries.ts`), and an update keeps the version, so add the update id to it: old data in a new shape stops the app. Try one update and one rollback.
- [ ] **Step 5: Show the pairing card on the web.** `SecuritySection.tsx` shows `PairPhone` only in development builds. Remove that condition once people can install the app, or their computer offers a code no phone can read.
- [ ] **Step 6:** One week of internal testing with TestFlight and Play internal testing. Then submit, with a staged rollout on Android. Submitting is outward-facing: ask the owner first.

---

## Order and coverage

Waves and dependencies are in the [delivery sequence](../ngertiin-mobile.md#delivery-sequence). Inside wave 1: A1 → A2 → A3 → A4, then A5 and A6, then A10 before A7, then A8 → A9 → A11 → A12. After that A16 to A20, then Android (A22), then notifications (A13 → A14 → A15), then A21. The tasks above stand in that order; their IDs are names, not an order.

| Prototype file | Task |
| --- | --- |
| `Connect` | A5 |
| `Office`, `Room`, `roomArt`, `Chrome`, `Phone` | A4, A7, A12; Android parts checked in A22 |
| `Deck` | A10, A11 |
| `Talk` | A19 |
| `Chats`, `Chat`, `Sheets` | A9, A12, A16, A19 |
| `Code`, `Review`, `Terminal` | A16, A17 |
| `Remote` | A18 |
| `Work` | A20a, A20b |
| `BotPages` | A20c |
| `Account`, `Lists` | A13, A20d, A20e, A20f |
| `System` (lock, widgets) | A13, A14, A15 |
| `kit`, `gestures`, `Segmented`, `PageFrame`, `motion` | A3 |
| `Gallery`, `Stage`, `catalog`, `store`, `view`, `data`, `workData`, `main` | Prototype only, not ported |
