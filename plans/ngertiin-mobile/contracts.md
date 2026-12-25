# Ngertiin Mobile server contracts

Part of the [mobile plan](../ngertiin-mobile.md). This file owns what the phone may call. Task numbers point to [server tasks](tasks-server.md).

**Summary.** Twelve API areas. Most of the surface already exists: the app uses part of the 554 routes in [`route-access.json`](../../apps/server/src/routes/route-access.json). New work is seven routes, one longer timeout, and new push payloads.

| Area | Exists | Extend | New |
| --- | --- | --- | --- |
| API-1 Identity and connection | Email code, password, social, MFA, sessions | Step-up list | `GET /mobile/config`, three pairing routes |
| API-2 Organizations and people | All | — | — |
| API-3 Computers | All | — | — |
| API-4 Bots | All | — | — |
| API-5 Conversations and turns | All | — | — |
| API-6 Decisions | Questions, website sign-in | Command wait time | Two direct-chat permission routes |
| API-7 Push and glance surfaces | Device registration, alerts, Live Activity | Every payload | `POST /push/answers` |
| API-8 Code | All | — | — |
| API-9 Screen and terminal | All | — | — |
| API-10 Work: Board, Goals, Routines | All | — | — |
| API-11 Library and account | All | — | — |
| API-12 Files | All | — | — |

## Rules for every call

| Rule | Value |
| --- | --- |
| Base address | The origin the user connected to. `https` required, except for `localhost` and private network addresses in development builds |
| Auth | `Authorization: Bearer nus_…`. Never cookies, never `/_workspace` |
| Client name | `X-Atlas-Client: ngertiin-ios/1.0.0` or `ngertiin-android/1.0.0`. The server knows these names and shows "Ngertiin for iOS" in the session list, the sign-in email and the pairing status. It never repeats other text a caller sends |
| Language | `X-Atlas-Locale: id-ID` |
| Repeated writes | `Idempotency-Key` with a UUID made when the user acts, reused on retry |
| Errors | `{error:{code,message,details,requestId}}`. Branch on `code`, never on `message` |
| `401` | `unauthorized`, or no code: drop the token of that server and open its sign-in. `mfa_required` instead opens the code step. Any other code refuses what was typed and keeps the session |
| `409` | Someone else changed it. Refetch, then show the current state |
| New routes | Declare them in `route-access.json`, or `route-access.test.ts` fails |
| Older server | A missing `GET /mobile/config` (404) means the server is too old: the app says so and does not connect |

Session lifetime is 14 days idle and 30 days in total. A phone in daily use therefore signs in once a month. The app says so two days ahead instead of failing by surprise.

## API-1 Identity and connection

### `GET /mobile/config` (new, public) · MOB-S1

Tells an app from the store what this server can do.

```json
{
  "contract": 1,
  "minimumApp": "1.0.0",
  "name": "Ngertiin",
  "webUrl": "https://ngertiin.example",
  "features": {
    "pairing": true,
    "permissionAnswers": true,
    "push": { "ios": true, "android": false }
  }
}
```

- `contract` goes up only when an old app would misbehave. The app shows "Perbarui aplikasi" when its own version is below `minimumApp`.
- `features.push.*` is `false` until MOB-S5 ships. After that it is true when the matching credentials are configured. Credentials alone are not enough: the payloads before S5 do not show in this app.
- No organization names, user counts or server version: the route is public.

### Pairing (new) · MOB-S2, MOB-S8

```
 web, signed in                  server (Redis)                phone
 POST /auth/pairings  ─────────► id, secret, 120 s
 show QR ◄──────────────────────
                                                    scan QR ─┐
                                 ◄── POST /auth/pairings/redeem {secret}
                                 one use, issues a session ──► {token, user}
 GET /auth/pairings/:id ◄──────── connected, "Ngertiin for iOS"
```

| Route | Access | Body | Returns |
| --- | --- | --- | --- |
| `POST /auth/pairings` | user, real session, step-up | — | `201 {id, secret, url, expiresAt}` |
| `GET /auth/pairings/:id` | user, only its creator | — | `{status: "waiting" \| "connected" \| "expired", device?}` |
| `POST /auth/pairings/redeem` | public | `{secret}` | `200 {token, user}` or `410 pairing_expired` |

- `url` is `https://<server>/pair#<secret>`. The secret sits behind `#`, so it never reaches an access log or a Referer header. The origin is the API address.
- The secret is 32 random bytes. Redis stores only its SHA-256 for 120 seconds. `GETDEL` makes it single use.
- Redeeming does not ask for a second factor again: creating a pairing already required a recently verified session. The new-sign-in email still goes out, and the session appears in the user's session list.
- The app shows the server address and the account name, and asks "Masuk sebagai Vina?" before it stores the token. That stops a stranger's code from signing a phone into the stranger's account.
- A system camera that opens the link lands on `/pair`, which explains how to get the app and offers `ngertiin://pair?server=…#secret`.

### Existing routes the app uses

| Purpose | Route |
| --- | --- |
| Email code | `POST /auth/email/request-code`, `POST /auth/email/verify-code` |
| Password | `POST /auth/password/sign-in` |
| Google, Apple | `POST /auth/native/session` with redirect `ngertiin://google-callback` and PKCE S256, browser to `/auth/social/:provider/start`, then `POST /auth/native/session/redeem` |
| Second factor | `401 mfa_required` with `mfaToken`, then `POST /auth/mfa/verify/options`, `POST /auth/mfa/verify` |
| Confirm again | `POST /auth/mfa/reauth` when a sensitive route asks for it |
| Who am I, sign out | `GET /auth/me`, `GET/DELETE /auth/sessions`, `DELETE /auth/sessions/:id` |
| Delete account | `POST /auth/account-deletion` |

## API-2 Organizations and people

`GET /teams`, `GET /teams/:t`, `GET /teams/:t/members`, `PATCH/DELETE …/members/:id`, `GET/POST /teams/:t/invitations`, `DELETE …/invitations/:id`, `GET /invitations`, `POST /invitations/:id/accept`. Roles are `ADMINISTRATOR`, `EDITOR`, `VIEWER`. The app hides what a role cannot do and still handles `403`.

## API-3 Computers

| Purpose | Route | Notes |
| --- | --- | --- |
| Rooms, health | `GET /agent/devices?teamId&metrics` | `online`, `metrics`, `box.state`, `desktops`, `access` |
| Wake | `POST /agent/devices/:id/box/resume` | Boxes only. Poll the list until `running`, at most 90 s |
| Sleep | `POST /agent/devices/:id/box/pause` | Needs `access` of `manage` or `owner` |
| Runtimes, limits | `GET /teams/:t/agent-runtimes*` | Labels, sign-in state, quota |

A Mac that is offline has no wake button. Sending a message to a Bot on a sleeping Box wakes it without a separate call.

## API-4 Bots

A Bot is a conversation with an `avatar`, so the list comes from API-5. `POST /agent/bots` creates one. `PATCH /agent/conversations/:id/title`, `…/avatar`, `…/model-config`; `POST …/runtime` moves it. `GET/POST /teams/:t/instructions`, `PATCH/DELETE …/instructions/:id`, `GET /teams/:t/providers`. Faces are the `pixel-v1…` recipe, drawn on the phone by `packages/pixel-avatar`.

## API-5 Conversations and turns

| Purpose | Route |
| --- | --- |
| List, search, archive | `GET /agent/conversations`, `PATCH …/:id/archive`, `GET /agent/unread-count` |
| Open, page back, mark read | `GET …/:id`, `GET …/:id/messages?before`, `POST …/:id/read` |
| Send or resume | `POST /agent/chat` (SSE) |
| Stop | `POST /agent/chat/:streamId/abort`, or `POST …/:id/cancel-runtime` when no stream is known |
| Steer, queue | `POST …/:id/steer`, `GET/DELETE …/:id/queue` |
| Groups | `GET /agent/conversations?kind=channel`, `POST /agent/channels`, `GET /agent/channels/mentions`, `GET …/:id/agents`, `PATCH …/:id/lead` |
| Full Access | `GET/PUT /agent/auto-mode/bypass` |
| Notify me | `PUT/DELETE …/:id/watch` |
| Live changes | `GET /teams/:t/agent-changes` (SSE) |

**Sending.** The app sends the same body as web: `id`, `teamId`, `messages`, `baseIndex`, `streamId`, `permissionMode`, `clientCapabilities: {serverQueue: true, secretCard: true}`. `streamId` is a UUID made on the phone, so a retry after a lost response resumes instead of repeating.

**Reading a turn.** The stream ends with `atlas-turn-complete`, `atlas-turn-paused`, `atlas-stream-done` or `error`. After a drop the app repeats the call with `resume: true` and `resumeFrom` set to the last event it applied. Timings come from [`agent-stream-recovery.ts`](../../apps/web/shared/agent-stream-recovery.ts). `409 transcript_out_of_sync` means reload the conversation, then send again.

**Background.** Both systems cut the socket soon after the app leaves the screen. That is fine: the run lives on the server. On return the app resumes the stream or, if the run ended, reloads the conversation.

**Team events.** `GET /teams/:t/agent-changes` sends `{sessionId, listingChanged?, workspaceChanged?}`, `{projectRegistry}`, `{boardChanged, boardId, cardId?}` and heartbeats. Fifteen quiet seconds mean the socket is dead. The stream closes when the app is in the background.

## API-6 Decisions

One Deck, three sources. The app merges them in this order: soonest expiry first, then oldest.

| Source | Read | Answer |
| --- | --- | --- |
| Question, plan, credential, skill import | `inputRequests` on `GET /agent/conversations?pendingDecision=true` | `POST …/:id/decisions/:requestId/answer` with `expected {category, version, originId}`; `…/snooze`; `…/resolve` |
| Command approval | `GET …/:id/permissions` (new) for conversations whose `runtimeState.requests` holds an `agent-permission` | `POST …/:id/permissions/:waitId` (new) |
| Website sign-in | `GET /teams/:t/credential-access` | `POST …/:id/approve`, `/deny`, `/manual`, `/cancel` with `revision` |

### Direct-chat permissions (new) · MOB-S3

Today a command waiting in a direct chat can be answered only by posting the whole chat again, or from a group. A Deck card and a notification button need a plain call.

`GET /agent/conversations/:sessionId/permissions?teamId=…`

```json
{
  "permissions": [
    {
      "waitId": "0d1f…",
      "kind": "execute",
      "title": "Run command",
      "command": "npm run migrate:staging",
      "askedAt": "2026-12-24T07:02:11.000Z",
      "expiresAt": "2026-12-24T07:10:11.000Z"
    }
  ]
}
```

`POST /agent/conversations/:sessionId/permissions/:waitId?teamId=…` with `{"decision": "approved" | "rejected"}` returns `{"ok": true}`, or `409 expired` when it was answered, timed out or superseded.

- Only the conversation's owner, only with a real session, always `Cache-Control: no-store`.
- `command` is the tool input's `command`, or its shortest readable form, cut at 4,000 characters. The client shows it whole and marks a cut one as "Terpotong. Buka chat untuk melihat semuanya."; that card has no approve gesture.
- Other request kinds (`authorization-rule`, `permission-grant`) stay in the chat for now. The Deck shows them with one button, "Buka chat".
- The audit event is `decision.answered` with `via: "mobile"`.

### Longer wait (extend) · MOB-S4

| Limit | Now | After |
| --- | --- | --- |
| A person's time to answer | 2 min | **8 min** |
| Gateway idle limit for a turn | 3 min, also while a person is thinking | 3 min, paused while a permission request is open |
| Status shows "stalled" | 10 min | 10 min |
| Gateway relay for a permission | 15 min | 15 min |

Each limit stays below the next, so the layer that knows why a turn stopped is the one that reports it.

## API-7 Push and glance surfaces

### Registration (exists)

`PUT /push/devices` with the raw APNs or FCM token, `DELETE /push/devices/:token` on sign-out, `PUT /push/live-activities`, `GET /push/computer-subscriptions`, `PUT /push/computer-subscriptions/:deviceId`. The Android `bundleId` must be `ai.ngertiin.android`. The server's APNs bundle must be `ai.ngertiin.ios`.

### Alert payload (extend) · MOB-S5

The current payloads were written for a native app that is not in this repository. Two facts force a change:

- `expo-notifications` reads the Android text from `data.message` and expects `data.body` to be a JSON string. Today `data.body` holds the text, so nothing would show.
- `expo-widgets` accepts only the attributes type `LiveActivityAttributes` with a `{name, props}` state.

iOS:

```json
{
  "aps": {
    "alert": { "title": "Rilis 2.4", "body": "Waiting for your approval: Run command" },
    "badge": 3, "sound": "default", "thread-id": "sess-1",
    "category": "NGERTIIN_PERMISSION", "interruption-level": "time-sensitive"
  },
  "server": "https://ngertiin.example",
  "accountId": "user-1", "teamId": "team-1", "sessionId": "sess-1",
  "decision": { "kind": "permission", "id": "0d1f…", "expiresAt": "2026-12-24T07:10:11.000Z", "answerToken": "…" }
}
```

Android (FCM data, all strings): `title`, `message`, `categoryId`, `channelId`, `tag`, `badge`, and `body` holding the JSON of `{server, accountId, teamId, sessionId, decision?, botAvatar?}`.

`server` is the public origin. A phone can be connected to several servers, so it routes a tap by `server` and `accountId`, and sends an answer only to an origin it is signed in to.

| Category | Buttons | Used for |
| --- | --- | --- |
| `NGERTIIN_PERMISSION` | Tolak, Izinkan sekali | A command that waits |
| `NGERTIIN_QUESTION` | Balas (text), Buka | A question without a file, plan or secret |
| `REPLY` | Balas (opens the chat, keyboard up) | A finished turn |

| Android channel | Importance |
| --- | --- |
| `decisions` | High, with sound |
| `updates` | Default |
| `running` | Low, silent, for the ongoing card |

Code Tasks keep their generic text. The notification never carries the command itself.

**Taking a notification back.** When a decision is answered elsewhere or expires, the server sends a second push with the same collapse ID (`decision:<id>`), no sound, no buttons, and "Sudah dijawab" or "Waktunya habis". A silent push would be thrown away by iOS when it is busy; a replacement is not.

### Answers from a notification (new) · MOB-S6

`POST /push/answers` is public. The token in its body is the permission; a path would end up in the server's and the proxy's request logs. It is 32 random bytes, stored as a hash in Redis, tied to one user, one conversation and one decision, valid until the decision expires (at most 1 hour for questions), used once.

| Body | Allowed for |
| --- | --- |
| `{"token", "decision": "approved" \| "rejected"}` | permission |
| `{"token", "text": "…"}`, text up to 4,000 characters | question |

Returns `200 {"ok": true}`, `410 answer_expired`. The handler runs the same functions as the signed-in routes and rechecks that the user may still read the conversation. The user can turn this off in Akun → Notifikasi; the server then leaves out the token and the category, and a tap opens the card. A button without a token would do nothing while the app is closed.

Why a token: when iOS starts the app in the background for a button, JavaScript may not run. A 60-line native module can post a token. It cannot safely share the app's session.

### Live Activity and Android card (extend) · MOB-S7

State, the same object for both systems, as `props` of `TurnActivity`:

```json
{
  "sessions": [
    { "id": "sess-1", "teamId": "team-1", "title": "Rilis 2.4", "phase": "running",
      "activity": "edit", "startedAt": 1798096931, "face": "data:image/png;base64,…" }
  ],
  "more": 0,
  "active": 1
}
```

- `activity` is one of `think`, `read`, `edit`, `execute`, `search`, `fetch`, `other`, from the newest running tool. It never carries a tool title, because titles can contain a command or a path.
- `face` is the Bot's still face as a 192 px palette PNG, only on the first session. The 29 built-in faces measure at most 576 characters, so the push stays under Apple's 4 KB. A push can start the card while the app is closed, and the widget cannot know a file path from a push.
- No text to translate is sent. The card chooses Indonesian or English from the phone's own locale.
- Phases stay as they are. A change of `activity` alone is sent at most every 15 seconds.
- iOS: `attributes-type` becomes `LiveActivityAttributes`, `content-state` becomes `{"name": "TurnActivity", "props": "<json string>"}`.
- Android: an FCM data message with `kind: "activity"` and the same JSON. The app's background task updates one ongoing notification.

### Widgets (no new route)

Widgets draw the last state the app saved. It saves after each Kantor refresh and from every push (`badge` is the number waiting). A widget shows "Terakhir 14.02" once its data is older than 30 minutes.

## API-8 Code

| Purpose | Route |
| --- | --- |
| Projects, new Task | `GET /agent/projects`, `GET /agent/projects/:id`, `POST /agent/projects/send` |
| Task list | `GET /agent/conversations` filtered to `workspace.projectId`; it already carries `runtimeState`, `projectOrganization`, `activitySeq`, `readSeq` |
| Snooze, settle, pin | `PATCH …/:id/project-organization` |
| Changes | `GET …/:id/project-workspace/diff?mode=task` for the list: everything since the Task's base, committed or not, then `&path=` per file (patch up to 256 KB, `truncated`) |
| Commit | `POST …/:id/project-workspace/git` with `operationId`, `expectedWorkspace`, `expectedRevision` |
| Pull request | `POST …/:id/project-workspace/pulls/create` `{base, title, body, draft, expected, operationId}` |
| Comments to the Bot | `POST /agent/chat` as one message that lists file, line and comment |

"Siap ditinjau" is computed on the phone: the Task is idle, not settled, not snoozed, and has activity the user has not read.

## API-9 Screen and terminal

**Screen.** `POST /teams/:t/runtime-desktop/:sessionId` (a Bot's desktop) or `…/runtime-desktop/runtime/:runtimeId` (a Computer) returns `{display}`. Then a WebSocket to `…/:display` carries RFB bytes as base64 text. A JSON frame `{"t":"control","owner":"human","confirm":true}` asks for control. The server drops input until it answers `human`; it may answer `busy` or `unsupported`. Closing the socket hands control back. React Native sockets can send the `Authorization` header; the first step of `MOB-A18` proves that against a real server.

**Terminal.** `GET /teams/:t/project-terminal/:sessionId` (WebSocket) with `terminalId`, `attach`, `shell`, `after`, `cols`, `rows`, `expectedWorkspace`. Only for a Code Task with a ready checkout. `after` replays what was missed, so returning to the app continues the same shell.

| Direction | Frames (JSON text) |
| --- | --- |
| From the server | `ready {terminalId, label, shell, attached}`, `data {sequence, data}` (base64), `gap`, `busy`, `expired`, `exit {code}`, `error {message}` |
| To the server | `input {data}` up to 16 KB of UTF-8, `resize {cols, rows}`, `ack {sequence}` for every `data`, `detach` keeps the shell, `terminate` ends it |

Nothing but `ack` may be sent before `ready`: the server closes the socket. Close code 4003 means access was taken away.

## API-10 Work

| Purpose | Route |
| --- | --- |
| Routines | `GET /teams/:t/agent-triggers`, `PATCH …/:id` (`enabled`), `POST …/:id/test-fire`, `GET /teams/:t/agent-triggers/history` |
| Board | `GET /agent/boards`, `GET /agent/boards/:b`, `PATCH` and `POST …/cards/:c/move`, `start`, `stop`, `resume`, `comments`, each with `revision` |
| Goals | `GET /agent/goals`, `PATCH /agent/conversations/:id/goals/:goalId` `{expected_revision, state}` |

Stopping a run never changes its Goal. Pausing or stopping a Goal also stops the run that works on it. The copy on both says which one happened.

## API-11 Library and account

`GET /agent/memories`, `DELETE …/:id`, `POST …/:id/restore` (undo); `/teams/:t/composio-connectors*`, `/teams/:t/skills/*`, `/agent/bot-imports/*`; `GET /teams/:t/website-credentials` (names and sites only); `GET /teams/:t/usage/query` (`/usage` counts in UTC days, the phone asks for its own), `GET /teams/:t/agent-runtimes/quota`, `GET /teams/:t/cloud/usage` on hosted; `GET /agent-journal`.

## API-12 Files

`POST /teams/:t/file-transfers`, upload to the returned address, `POST …/:groupId/finalize`, `GET …/:groupId/download`. Limit 100 MB on the phone. Attachments to a message follow the same path as web: `GET …/:id/attachments/:groupId`. Downloads go to the app's cache and open through the system share sheet.
