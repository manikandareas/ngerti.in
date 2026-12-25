# Ngertiin Mobile implementation plan

**Development plan · 24 December 2026.** Written against application revision `f5619f51` (server `0.145.10`) and the approved web prototype in [`apps/web/src/gallery-mobile`](../apps/web/src/gallery-mobile). No mobile code exists yet. Library versions were read from npm and the Expo SDK 58 compatibility list on the same day.

**Release goal.** From an iPhone or Android phone, a verified user connects to their own Ngertiin server by scanning a code, sees which Bots are working, answers a waiting decision from the lock screen, sends a Bot a task by voice, reviews a code change and opens a pull request, and takes over a Computer's screen. All work keeps running on the server.

**Scope rule.** The phone is a client. It never runs a Bot, a harness or a repository. It holds a session token, a cache that can be thrown away, and unsent user input.

| Start here | What it determines |
| --- | --- |
| [Scope and decisions](#scope-and-decisions) and [Decision register](#decision-register) | What ships, what waits, and the defaults the owner can still change |
| [Feature map](#feature-map) | Where every Ngertiin feature lives on the phone, its API and its release wave |
| [Server contracts](ngertiin-mobile/contracts.md) | Every API area: what exists, what must be extended, what is new |
| [Experience](ngertiin-mobile/experience.md) | Exact UI: sizes, colours, motion, gestures and copy per screen |
| [Server tasks](ngertiin-mobile/tasks-server.md) | `MOB-S1` to `MOB-S8`, step by step with tests |
| [App tasks](ngertiin-mobile/tasks-app.md) | `MOB-A1` to `MOB-A22`, step by step with tests |
| [Delivery sequence](#delivery-sequence) | Order, dependencies and the exit check of each wave |

The prototype is the visual authority. Where this plan and the prototype differ on a pixel, the prototype wins. Where they differ on behaviour that the server cannot support, [Deviations from the prototype](#deviations-from-the-prototype) wins.

## Scope and decisions

| Build | Defer until measured |
| --- | --- |
| iOS 17+ and Android 10+, phones, portrait | Tablets, foldables, landscape (except the remote screen), watch, car |
| One app for hosted and self-hosted servers, several servers at once | Push relay for servers run by other people (see D3) |
| QR pairing, email code, password, Google and Apple sign-in, TOTP and backup codes | Passkeys: associated domains must be compiled into the app, so arbitrary self-hosted domains cannot use them |
| Push with answers, Live Activity, Dynamic Island, Android ongoing card, three widgets | Siri and App Shortcuts, Control Center button |
| Hold-to-talk with on-device recognition | Voice replies from a Bot |
| Reading cache and a send outbox while offline | Offline answers to decisions: a stale approval is dangerous |
| Review by hunk, comments, commit, push, pull request | Editing files on the phone, resolving merge conflicts |
| Watching and controlling a Computer the user already may control on the web | Any new access. The phone adds none |

Out of scope on every platform: Operator back office (`apps/admin`), Cloud checkout inside the app (store payment rules apply), connecting infrastructure integrations (AWS, clusters and similar). Those screens open the web.

### Deviations from the prototype

The prototype uses sample data. These points change when it meets the real server.

| Prototype | Real behaviour | Reason |
| --- | --- | --- |
| Any command waits for you as long as needed | A command request expires. The card shows the time left | The bridge gives a person 2 minutes today ([`openab-permission-bridge.ts`](../apps/server/src/lib/claude-code-preview/openab-permission-bridge.ts)). `MOB-S4` raises it to 8 |
| "Tunda 1 jam" on every card | Only questions can be snoozed. On a command the upward swipe is disabled | Only `inputRequests` has a snooze endpoint. A blocked run cannot wait an hour |
| "Urungkan" after answering | The app holds the answer 3.6 s, then sends it. "Urungkan" cancels the hold | The server cannot take back an answer |
| "Langkah 4 dari 6" | "Mengubah file · 6 mnt". The step count appears only when the runtime publishes a plan | The snapshot has tools, not a total |
| Plain-language title on each hunk | File name plus the function in the hunk header | No server summary exists. See D6 |
| Terminal from any Computer | Terminal opens from a Code Task's checkout. A Computer lists its Tasks | The generic terminal is retired in [`runtime-streams.ts`](../apps/server/src/routes/teams/runtime-streams.ts) |
| "Nyalakan lampu" on any Computer | Only on Boxes. A personal Mac says "Nyalakan dari Mac-mu" | The server can resume a Box, not a Mac |
| Approve in place from the Android lock screen | "Tolak" answers in place. "Izinkan" opens the app after unlock | Only iOS can require unlock on a notification button |

## Feature map

Wave numbers refer to [Delivery sequence](#delivery-sequence). "API" names the area in [contracts](ngertiin-mobile/contracts.md).

| Ngertiin feature | Phone place | Phone-specific interaction | API | Wave |
| --- | --- | --- | --- | --- |
| Account, sign-in, MFA, sessions | Connect flow; Akun → Keamanan | Scan QR; code autofill; biometric lock | API-1 | 1 |
| Several servers and organizations | Server pill on Kantor | Tap to switch; each has its own cache and push registration | API-1, API-2 | 1 |
| Computers (Mac, Box) | Kantor room; Komputer | Swipe rooms; lights off = asleep; tap to wake | API-3 | 1 |
| Bots, Chief of Staff | Bot in the room; Bot page | Tap to chat; aim with Talk | API-4 | 1, 4 |
| Direct chat | Chat tab | Swipe right to reply; hold a run to stop | API-5 | 1 |
| Groups, Group Lead, mentions | Chat tab, `@` chips | Faces cluster; mention chips above keyboard | API-5 | 1 |
| Files in chat | Composer plus; bubble card | Camera, gallery, file; share sheet both ways | API-5, API-12 | 1 |
| Queue, steer, stop | Run bar and Run sheet | "Antrekan" or "Belokkan" | API-5 | 1 |
| Questions, plans, credentials, skill import | Deck | Swipe a card; hold for destructive | API-6 | 1 |
| Command approvals | Deck; notification | Same, with expiry | API-6 | 1, 6 |
| Website sign-in approval | Deck | Biometric before approve | API-6 | 1 |
| Full Access and Auto Mode | Tambahkan sheet switch | Confirm once per conversation | API-5 | 1 |
| Notifications | System; Akun → Notifikasi | Answer on the lock screen | API-7 | 6 |
| Running work at a glance | Live Activity, Dynamic Island, Android card, widgets | Glance, tap to open the run | API-7 | 6 |
| Projects and Code Tasks | Code tab | Swipe to snooze; Ready card on top | API-8 | 2 |
| Review, comments, commit, PR | Review page | One hunk per page, tap a line | API-8 | 2 |
| Task terminal | Terminal page | Key row, command chips | API-9 | 2 |
| Computer screen | Remote page | Trackpad, zoom follows pointer | API-9 | 3 |
| Voice to a Bot | Talk button on every tab | Hold, aim, release | API-5 | 3 |
| Routines (cron, heartbeat, loop) | Kerja → Hari ini | Swipe to pause; run now | API-10 | 5 |
| Goals | Kerja → Goals | Blocked goal opens the Deck | API-10 | 5 |
| Board | Kerja → Board | One column per page; hold to lift a card | API-10 | 5 |
| Create and edit a Bot, instructions | Bot baru; Bot page | Shuffle the face | API-4 | 5 |
| Memory | Akun → Memori | Swipe to delete with undo | API-11 | 5 |
| Marketplace: apps, Skills, templates | Akun → Marketplace | OAuth in a browser sheet | API-11 | 5 |
| Saved website credentials | Akun → Login & browser | Biometric to open; never shows a password | API-11 | 5 |
| Files and artifacts | Akun → File | Share sheet, open in another app | API-12 | 5 |
| Usage and limits | Akun → Pemakaian | Meters, 7-day bars | API-11 | 5 |
| Members, invitations | Akun → Anggota | Share an invite link | API-2 | 5 |
| Audit | Akun → Audit | Read only | API-11 | 5 |
| Search | Magnifier on Kantor and Chat | One field for chats, Bots and Tasks | API-5 | 5 |
| Integrations, webhooks, provider keys, billing, delete organization | Link "Buka di web" | Opens the server's web in a browser sheet | — | 5 |

Account deletion is reachable inside the app because both stores require it for apps with sign-up. The route exists (`/auth/account-deletion`).

## Architecture

```
 iPhone / Android                                   Ngertiin server (hosted or self-hosted)
 ┌──────────────────────────────────────┐           ┌─────────────────────────────────────┐
 │ expo-router screens                  │  HTTPS    │ Hono routes, Bearer session token   │
 │   └ TanStack Query  ◄── SQLite cache │ ────────► │  /auth /agent /teams /push /mobile  │
 │ team event stream (SSE)              │ ◄──────── │  /teams/:t/agent-changes            │
 │ chat turn stream (SSE, resumable)    │ ◄──────── │  /agent/chat                        │
 │ desktop + terminal sockets           │ ◄───────► │  runtime-desktop, project-terminal  │
 │ SecureStore: one token per server    │           │ Redis: pairing, answer tokens       │
 │ notification actions (native)        │ ────────► │  /push/answers                      │
 │ widgets, Live Activity, ongoing card │ ◄──APNs── │ lib/push                            │
 └──────────────────────────────────────┘ ◄──FCM─── └─────────────────────────────────────┘
```

Four rules hold this together.

1. **Server owns state.** The team event stream only says "this conversation changed". The app refetches through TanStack Query. No reducer rebuilds server state from events, except the live chat turn.
2. **Bearer, not cookies.** The app calls the same upstream routes as the CLI and desktop. It does not use the `/_workspace` browser proxy. In production one origin serves both, so the address the user knows is the API address.
3. **One token per server** in the system keychain, never in the cache, a widget, a log or a push payload.
4. **Decisions are online only.** Messages may wait in an outbox. Answers may not.

### Repository responsibilities

| Location | Responsibility |
| --- | --- |
| `apps/mobile` (new) | The Expo app. Own `package.json` and `bun.lock`, like `apps/web` and `apps/admin`. Not a root workspace |
| `apps/mobile/app` | Routes only. Each file renders one screen from `src/features` |
| `apps/mobile/src/features/<name>` | One folder per product area: screens, its queries, its pure logic and tests |
| `apps/mobile/src/kit` | Port of the prototype's `kit.tsx`, `gestures.tsx`, `Segmented.tsx`, `motion.ts` |
| `apps/mobile/src/api` | HTTP client, query keys, event stream, turn stream |
| `apps/mobile/src/system` | Push, notification task, widgets, Live Activity, biometric lock |
| `apps/mobile/modules/decision-actions` | One small Swift module that answers from a notification when the app is not running |
| `packages/design-tokens`, `packages/pixel-avatar` | Read as they are. The app generates its theme and draws faces from them |
| `apps/web/shared` | Read as it is: SSE parser, reconnect timings |
| `apps/web/src/api/*-types.ts` | `import type` only, so web and mobile share one description of the API |
| `apps/server` | New routes and push payloads listed in [contracts](ngertiin-mobile/contracts.md) |
| `apps/web` | "Sambungkan ponsel" page with the QR code, and the `/pair` landing page |

Sharing by path keeps the change small. Extract a package only when a second consumer needs runtime code from `apps/web/src`.

### Libraries

The owner fixed Expo. The rest is chosen for this app. Versions marked • are the ones Expo SDK 58 pins; `bunx expo install` selects them.

| Need | Choice | Why this one |
| --- | --- | --- |
| Platform | Expo `~58.1.5`, React Native `0.88.2`•, React `19.3.0`• | Current stable SDK. SDK 59 is still on the `next` tag |
| Navigation | `expo-router ~58.1.2`• with its headless tabs (`expo-router/ui`) and native stack | Native tabs cannot hold the raised Talk button. The native stack gives real back gestures |
| Styling | `uniwind 1.14.1` + `tailwindcss 4.3.5` | The prototype is Tailwind classes, so screens port almost line by line. Themes are CSS variables, with `ios:` and `android:` variants and a scoped theme for the dark pages. NativeWind 4 stays on Tailwind 3. Unistyles would mean rewriting every class |
| Motion | `react-native-reanimated 4.7.1`•, `react-native-worklets 0.13.3`• | Springs and gestures run on the UI thread |
| Gestures | `react-native-gesture-handler ~3.3.0`• | Deck, aim, swipe rows, trackpad |
| Drawing | `@shopify/react-native-skia 2.14.0`• | Rooms, 32×32 faces and the diff texture need crisp pixels and many shapes per frame |
| Icons | `lucide-react-native 1.96.0`, `react-native-svg 15.16.0`• | Same icons as web |
| Server state | `@tanstack/react-query 5.108.9` with the persist client | Same library as web. Handles cache, retry and focus refetch |
| Local storage | `expo-sqlite ~58.0.20`• (`kv-store`) | Holds the query cache, outbox and settings. One dependency instead of MMKV plus a database |
| Secrets | `expo-secure-store`•, `expo-local-authentication`• | Keychain and Keystore, Face ID and fingerprint |
| Long lists | `@shopify/flash-list ~2.3.2`• | Chat and lists |
| Keyboard | `react-native-keyboard-controller 1.22.7`• | The composer must follow the keyboard frame by frame on both systems |
| Chat text | `react-native-enriched-markdown 1.2.0` | Native text selection. `MOB-A9` tests streaming before it is kept |
| Speech | `expo-speech-recognition 58.2.0` | Live partial text from the system recognizer. The server's transcription returns only at the end |
| Camera, files, haptics | `expo-camera`•, `expo-image-picker`•, `expo-document-picker`•, `expo-file-system`•, `expo-sharing`•, `expo-haptics`• | First-party |
| Push | `expo-notifications ~58.1.12`•, `expo-task-manager`• | Raw APNs and FCM tokens, buttons with text input. No Expo push service involved |
| Widgets, Live Activity, Android card | `expo-widgets ~58.0.35`•, `@expo/ui ~58.2.1`• | One library covers all three. Its payload format sets the server contract in API-7 |
| Computer screen | `@novnc/novnc 1.7.0` in an Expo DOM component | Same decoder as web. React Native owns the socket, so the token never enters the web view |
| Terminal | `@xterm/xterm 6.0.0` in an Expo DOM component | Same emulator as web |
| Tests | `jest-expo`•, `@testing-library/react-native 14.1.1`, Maestro | Logic, components, full flows |
| Build | EAS Build, Submit, Update | Signed builds for both stores, and JavaScript fixes without review |

Not used: Zustand, MMKV, a bottom sheet package, Moti, Notifee, Sentry. React state, the prototype's own sheet and Reanimated cover those. Add crash reporting when the first outside tester joins.

### Toolchain

Checked on 25 December 2026: macOS 26.3, 8 GB of memory, Xcode 26.6, Java 17, CocoaPods and `adb`. Expo SDK 58 needs Xcode 26.4 or newer. Xcode 26.6 does not support macOS 27, so stay on macOS 26.

- Build for iOS on this Mac with `bunx expo run:ios`. Waves 1 to 4 need no EAS, Expo account or paid Apple account.
- Expo Go cannot run this app: widgets, Skia, push and the native module need a development client.
- Use Node 24 in `apps/mobile` (`.nvmrc`). The machine's Node 27 alpha is outside Expo's supported range.
- **Simulator first.** It has no camera and cannot judge touch, haptics or speed.
- **A real iPhone works with a free Apple ID**, by cable, with `bunx expo run:ios --device`. Such a build expires after 7 days and cannot use push. Set `IOS_BUNDLE_ID=ai.ngertiin.ios.dev` for it, so the real ID stays free for the paid team.
- Android builds run on EAS, on a free Expo account, and are tried on a real phone. Google asks for 16 GB of memory for Android Studio with its emulator, so neither is installed here.
- Wave 6 needs a paid Apple Developer account with an APNs key, and a Firebase project for FCM. Nothing else uses Firebase.

### Working without the owner

The owner will leave this work to run alone. Waves 1 to 4 can, under these rules.

- One local commit per task on `main`. No push, deploy or store upload.
- The working tree holds the owner's unfinished work. Stage only the task's own lines. `route-access.json` and `workspace-route-policy.ts` hold changes of both.
- What needs a password, a login, a payment or a real phone goes on a list of open checks. It is never reported as passed.
- Stop and report when MOB-S3 shows that a REST answer does not continue the turn. Other tasks build on it.

## Delivery sequence

Each wave ends with something a person can use. Server tasks come first in each wave because app builds in people's hands outlive server deploys.

| Wave | Tasks | Exit check |
| --- | --- | --- |
| **1. Connect and answer** | S1 config, S2 pairing, S3 permissions, S4 longer wait, S8 web page; A1–A12 | Scan the QR, land in the office. Ask a Bot for something that needs a command, approve it in the Deck, watch the reply finish. Kill the network mid-reply and see it resume |
| **2. Code** | A16, A17 | Review a real change with 7 hunks, leave one comment, commit, open a draft PR. Run a test in the Task terminal |
| **3. Hands and voice** | A18, A19 | Take over a Box and a Mac, type a password into a page, hand back. Hold Talk on each tab, aim, send |
| **4. Everything else** | A20 | Every row of the feature map except notifications and widgets opens and works or opens the web |
| **5. Android** | A22 | The checks of waves 1 to 4 pass on a real Android phone |
| **6. Reach me** | S5 push payload, S6 answer tokens, S7 Live Activity; A13–A15 | With the app killed: deny from the lock screen on both systems, approve on iOS after Face ID. Answer on web and see the phone's notification change. Live Activity follows a run to its end |
| **7. Release** | A21 | Accessibility, performance and store checks below pass. Internal testing on TestFlight and Play for a week |

Waves 1 to 4 are built and checked on iOS only: the simulator, plus a real iPhone for camera, Talk, haptics and speed. Wave 6 needs real phones of both systems. Waves 2 and 3 do not depend on each other. Wave 6 needs S3 and the Akun page from A20.

The owner decided on 25 December 2026: iOS first, and notifications last. Android stands before notifications because it needs no paid account, and because A13 to A15 then build both systems once. Task IDs are names, not an order. Until wave 6 the phone shows a waiting decision only while the app is open, so a command can expire unseen after the 8 minutes of S4.

### First change to implement

`MOB-S3`. It is small, useful by itself, and proves the riskiest assumption: that a command waiting in a direct chat can be answered over plain REST and the turn continues.

## Acceptance

| Area | Pass condition |
| --- | --- |
| Look | Side by side with the prototype at 393×852, each screen matches in layout, colour, type size and copy, in Paper and Ink, on both systems |
| Speed | Kantor from a cold start with cache: content under 1.0 s on a mid-range Android phone. Deck and Talk gestures hold 60 frames per second |
| Truth | No screen shows sent, answered, stopped or awake before the server confirms it. Pending states say so |
| Offline | Chats and Tasks open from cache. A message sent offline arrives once after reconnect. Decisions refuse to answer |
| Several servers | Two servers with the same person never mix data, tokens, badges or notifications. Signing out of one removes its push registration and cache |
| Safety | Removing the phone's session on the web signs the phone out on its next request, and its old notification buttons stop working |
| Access | VoiceOver and TalkBack can answer a card, send a message and review a hunk without a drag. Every gesture has a button. Largest text size stays usable. Reduced motion removes slides and springs |
| Privacy | Lock screen text for Code Tasks stays generic, as today. No command, prompt or secret in a log, a widget or a push payload |

## Decision register

Defaults apply unless the owner changes them. Each names the task it affects.

| ID | Question | Default | Affects |
| --- | --- | --- | --- |
| D1 | How long may a command wait for a person? | 8 minutes. The gateway's own limits are 10 and 15 | S4 |
| D2 | May a notification approve without opening the app? | iOS yes, after unlock. Android only deny. A setting turns it off | S6, A14 |
| D3 | Push for servers run by other people | Not in the first release. Apple and Google accept pushes only from the holder of this app's keys, so a server the owner does not run needs a relay. The app then says "Notifikasi belum tersedia di server ini" | S5, A13 |
| D4 | App language | Indonesian as in the prototype, plus English. Follows the phone | A3 |
| D5 | Identifiers | iOS `ai.ngertiin.ios`, Android `ai.ngertiin.android`. The server already requires the Android one | A1 |
| D6 | Plain-language hunk titles | Not in the first release. Later a Bot can write them when it finishes a Task | A16 |
| D7 | Apple sign-in | Offer it wherever Google is offered. Check the store rule again before submission | A5 |
| D8 | Oldest systems | iOS 17, needed for widget buttons. Android 10 | A1 |

## Risks

| Risk | Early check | Fallback |
| --- | --- | --- |
| `expo-widgets` is young. Android support sits behind `enableAndroid` | Build one Live Activity and one Android card in A15 before the rest | Swift target through `@bacons/apple-targets`; plain Android notification. A13 and A14 work without A15, so the release can go out first and A15 follow in an update |
| Android problems show up late: speed on cheap phones, keyboard, back gesture, the text renderer | Write the `android:` styles while porting. The Android bundle must build at the end of every wave | A22 measures first and fixes before notifications start |
| Desktop frames cross the web view bridge as base64 | Measure a 1080p Box in the first step of A18 | A one-use socket ticket so the web view connects by itself |
| The longer permission wait touches the Rust gateway | S4 has its own test and ships alone | Keep 2 minutes; the app already shows expiry |
| Self-hosted servers update later than the app | `GET /mobile/config` tells the app what the server can do | Hide the feature, or ask the operator to update |
| Android vendors kill background work | Test on Samsung and Xiaomi, not only Pixel | FCM high priority carries the visible text itself |
