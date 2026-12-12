# Proactive Bots — Implementation Plan

Phases 1–4 describe the per-Bot implementation and its verification on 2026-12-12.

**Next implementation** — [Chief of Staff delivery for proactive Bots](proactive-chief-of-staff-plan.md).
The new plan supersedes the per-Bot delivery destination, speaking budgets, digest,
visibility rules and follow-up routing below. Keep this document as the baseline for
specialist checks, signals, Goals, integrations, Watches and historical verification.
The verification below does not cover Chief of Staff delivery.

## 1. Goal

A Bot helps its owner without being asked: it checks in, follows up on open work, prepares drafts, starts Goals on its own and raises urgent problems at any hour. It stays silent when nothing matters and never floods the user.

It works from conversation alone. A new user with no integrations still gets value, e.g. for a research topic: a morning follow-up on where the work stopped, a newly published relevant paper, a prepared outline draft, a reminder of a deadline the user mentioned, or a Bot-started Goal such as "collect 20 core references". With an empty conversation the Bot stays silent.

## 2. Decisions

| Topic | Decision |
|---|---|
| Who may start a Goal | A person, **or** the Bot's own proactive check (replaces "Only a person starts a Goal") |
| Bot-started Goal | Active immediately; the user is told in the Bot DM and can stop it |
| Where proactive messages go | The Bot DM |
| Default | On for every Bot |
| Limits | By **priority** (urgent / normal / digest), not one flat daily cap |
| Sensing vs speaking | Limits govern when a Bot *speaks*; work the user or a Goal asked to monitor keeps running at any hour |
| Event sources | Registered deterministically by the server; the Bot may only narrow them with watches (Phase 4) |
| Silence | Default outcome; `HEARTBEAT_OK` keeps a check invisible (existing quiet path) |

Unchanged invariants: initiative adds no authority (credential scope, grants and membership are rechecked by the existing dispatch path); no fallback to another computer or billing account.

## 3. Prior art

- **OpenClaw heartbeat**: periodic agent turn (default 30 min), `HEARTBEAT_OK` drops a no-news reply, `activeHours` is optional (absent = 24 h), and a system event wakes the agent immediately outside the schedule. No per-day message quota.
- **ChatGPT Pulse**: one overnight research run, delivered as a morning digest; a digest product, not an alerting one.

Takeaway: optional active hours plus an urgent path that bypasses them, and digests for low-value updates. A hard daily quota would block real incidents.

## 4. Architecture

```
 hourly tick (active hours) ─┐
 internal signals (Ph. 2, §7)┼─▶ Bot proactive check ─▶ proactive_report(priority, topic_key)
 app events (Ph. 3, §8) ─────┤   (LLM turn, Bot DM)              │
 watches filter (Ph. 4, §9) ─┘                                   │
                                                                  ▼
                                                      server priority gate
                                         urgent ─▶ deliver now (dedupe + flood cap)
                                         normal ─▶ deliver in active hours, within soft budget,
                                                   otherwise queue for the digest
                                         digest ─▶ queue; one combined message at the next
                                                   first check of the day
```

Phase 1 reuses the session Routine (heartbeat) machinery:

- Each Bot owns one system-created heartbeat Trigger: `source: 'automation'`, `dedupeKey: 'proactive:<sessionId>'`, name "Proactive check-ins", interval 3600 s, the user's time zone and active hours.
- A proactive turn may only become visible after the server accepted a `proactive_report` call. Without an accepted report, the turn ends quiet. The gate is enforced by the server, not by the prompt.
- A turn started by that Trigger is the only non-human turn allowed to create a Goal; such Goals carry `startedBy: 'bot'`.

## 5. Priority rules (server-enforced)

| Priority | Examples | Active hours | Limit |
|---|---|---|---|
| **urgent** | Service down, failed deploy, security problem, deadline today at risk | Bypassed | Per `topic_key`: one message, then only on a state change (`worse` / `resolved`), at most once per 30 min |
| **normal** | Follow-up on work, draft ready, new relevant finding | Outside: queued for the digest | Soft budget 3 per local day; overflow is queued for the digest, not dropped |
| **digest** | Nice-to-know updates, summaries | Always queued | Delivered as one message on the first check inside active hours |

Other rules:

- **Active hours**: default 08:00–21:00 in the Trigger time zone, editable per Bot (stored on the proactive Trigger, changed through the Routine PATCH API and the Routine detail UI).
- **Topic dedupe**: a `normal` report with a `topic_key` already delivered in the last 24 h is queued unless `change` is set.
- **Sensing vs speaking**: outside active hours the *generic* hourly check sleeps (it is the expensive, speculative part). Goals (including Bot-started ones) and user-created Routines and webhook Triggers keep running 24 h as today; when they find an urgent problem they report it with `urgent`.
- **Manual "run now"** is never gated: a person asked.
- **Feedback**: a user marking a message "not urgent" is stored on the Trigger and passed to future checks as context (no automatic threshold math in Phase 1).

## 6. Phase 1 — Proactive core

### 6.1 Policy module

New `apps/server/src/lib/agent/proactive.ts` (pure, no DB):

- Constants: interval 3600 s, default active hours 8–21, normal budget 3, urgent repeat window 30 min, normal topic window 24 h, active Bot-started Goal cap 3, `PROACTIVE_DEDUPE_PREFIX = 'proactive:'`, `PROACTIVE_ROUTINE_NAME`.
- `PROACTIVE_INSTRUCTIONS` — the Routine prompt: review the conversation, Goals and allowed tools (including web search); act only when it clearly helps; before any visible message call `proactive_report` and follow its answer; one morning message per day (digest + follow-ups combined); may start a Goal and must say so; prepare drafts, never send on the user's behalf; when the user discusses systems that can fail, offer to set up monitoring (webhook Trigger from Grafana/Uptime Kuma, or a Routine); otherwise `routine_no_update` + `HEARTBEAT_OK`.
- `isProactiveRoutine(trigger)`.
- `localClock(now, timeZone) → { day, hour, minute }` via `Intl.DateTimeFormat` (`hourCycle: 'h23'`).
- `withinActiveHours(clock, activeHours)`.
- `decideReport(state, report, now) → { action: 'deliver' | 'queue' | 'reject', reason }` — the whole table in §5 as one pure function.
- `nextProactiveState(state, decision, report, now)` — updates day counters, topic history (last 50 keys) and the digest queue (last 20 items).
- `proactiveTurnContext(now, state)` — "this check is proactive; silence is the default" plus JSON `{ localTime, timeZone, firstCheckToday, normalLeftToday, digestQueue, recentTopics, notUrgentFeedback }`.

Stored on the Trigger (`trigger-db-types.ts`):

```ts
type ProactiveState = {
  activeHours: { from: number; until: number } // local hours, default 8 / 21
  day?: { day: string; checks: number; normal: number }
  topics?: { key: string; priority: 'urgent' | 'normal'; at: Date; change?: string }[]
  digest?: { text: string; at: Date }[]
  notUrgent?: { key: string; at: Date }[]
}
// AgentTrigger.proactive?: ProactiveState
```

Test `proactive.test.ts`: active-hour boundaries (Asia/Jakarta), urgent bypasses hours and budget, urgent repeat within 30 min rejected unless `change`, normal outside hours queued, normal over budget queued, normal duplicate topic in 24 h queued, digest always queued, day counters reset, queues capped.

### 6.2 `proactive_report` tool

New Bot tool, available only during a proactive turn or a turn of a Bot-started Goal (other turns get `not_proactive_turn`):

```
proactive_report({
  priority: 'urgent' | 'normal' | 'digest',
  topic_key: string,           // e.g. "incident:api-prod", "research:outline-ch3"
  summary: string,             // one line, used for the digest and topic history
  change?: 'worse' | 'resolved' | 'new_info'
}) → { deliver: boolean, reason: string }
```

- Implemented next to the existing Routine tools (`routine_no_update`, `observe_routine`) in `claude-code-preview/preview-tools`.
- Applies `decideReport` and stores `nextProactiveState` atomically on the Trigger; records the accepted report on `heartbeatRun` (`heartbeatRun.reportAccepted = true`).
- `deliver: false` tells the Bot to finish with `HEARTBEAT_OK`; the summary is already queued.

### 6.3 Server-enforced visibility

`routes/agent/chat-preview-finish.ts` / `routine-heartbeat.ts`:

- `heartbeatMayBeQuiet`: for a proactive Trigger, the turn is quiet unless `heartbeatRun.reportAccepted` is set or a Goal was started in this turn (`sourceTurnIds` contains the stream). This holds even if the Bot wrote text without reporting.
- `settleRoutine`: on `reported`, nothing to count (counting happens in `proactive_report`).
- Bot-started Goal turns use the same rule: their visible message needs an accepted `proactive_report`; Goal state changes (`report_goal`) are unaffected and stay visible in the Goals panel.

### 6.4 A proactive Routine for every Bot

- `trigger-service/create-validation.ts`: accept `timeZone` on `heartbeat` Triggers as well as `cron`.
- `trigger-service/quota.ts`, `create.ts`, `update.ts`: proactive Triggers do not count toward or require Trigger quota (`dedupeKey: { $not: /^proactive:/ }`; skip the quota assert on create and re-enable when proactive). `update.ts` accepts `proactiveActiveHours` for proactive Triggers only.
- New `proactive-routine.ts`: `ensureProactiveRoutine({ userId, teamId, sessionId, timeZone })` → `createTrigger` with §4 values and caller context `{ userId, teamId, sessionId: <Bot session>, source: 'automation' }`, so the Trigger keeps the Bot session's credential scope. Idempotent via `dedupeKey`; failures are logged (`agent.proactive.ensure_failed`) and never block Bot creation. Lazy import of `createTrigger` to avoid a cycle.
- `bots.ts`: `NewBot.timeZone?`; `createBot` calls `ensureProactiveRoutine` for a new Bot.
- `routes/agent/routes-conversations-avatar.ts`: `createBotBody` accepts `timeZone`.
- Web: `window-channels.ts` type gains `timeZone?`; `NewChatButton.tsx` sends `Intl.DateTimeFormat().resolvedOptions().timeZone`; Routine detail shows active hours as two hour pickers for the proactive Routine.
- New `apps/server/scripts/backfill-proactive-routines.ts [--time-zone <IANA>]` for existing unarchived Bots (default `UTC`).

### 6.5 Scheduler

`routine-heartbeat-scheduler.ts` → `admitHeartbeat`, proactive Trigger, not a manual run:

1. Outside active hours: move `heartbeatNextAt` to the next slot and return (no LLM turn).
2. When the check is dispatched to the Bot (the pre-prompt fence): increment `day.checks`. A claim deferred because the computer is offline does not count.
3. Append `proactiveTurnContext` to `turnContext`. On the first check of the day the context includes the digest queue, and the Bot is told to send it as one message (`proactive_report` with `topic_key: "digest:<day>"`, priority `normal`; delivery clears the queue).

Goal and user Routine scheduling is unchanged, so monitoring responsibilities keep running at night.

### 6.6 Bot-started Goals

- New `proactive-turn.ts`: `isProactiveTurn(scope, streamId)` — an enabled proactive Trigger of this Bot (same team, owner, target session) has `heartbeatRun.streamId === streamId`.
- `workspace-goals.ts`:
  - `WorkspaceGoal.startedBy?: 'bot'`; `goalView` exposes it.
  - `captureWorkspaceGoal`: a non-human, non-group turn is allowed when it is the Bot's proactive turn **and** creates a new Goal (`expected_revision === 0`, no `goal_id`). It cannot change a Goal a person started.
  - Cap: more than 3 active Bot-started Goals for this Bot → `429 proactive_goal_limit`.
- Web `ChatSummaryGoals.tsx`: "Started by Bot" label; Indonesian string in `i18n/locales/id.json`.

### 6.7 Documentation

- `apps/docs/using/proactive-bots.mdx`: "Proactive check-ins" row (hourly in active hours, priorities, off switch = disable the Routine); priority table; replace "Only a person starts a Goal" with the Bot-started Goal rule; recipe "Alerts at night": connect Grafana or Uptime Kuma to a webhook Trigger — it runs at any hour.
- `apps/docs/using/goals.mdx`: Goals labeled **Started by Bot**.

### 6.8 Verification

Automated: `bun test` for `proactive.test.ts` (policy), `proactive.mongo.test.ts` (ensure is idempotent; `proactive_report` stores state atomically; `isProactiveTurn` true only for the Bot's proactive stream; quiet unless a report was accepted), `routine-heartbeat.test.ts`, `trigger-service/*`; `bun run typecheck` in `apps/server` and `apps/web`.

Real flow (dev stack, signed in through the local inbox):

1. Create a Bot → one `proactive:<sessionId>` Trigger with the browser zone and default active hours.
2. Empty conversation, "run now" → quiet, `day.checks = 1`.
3. Research case: discuss a thesis topic and a Friday deadline, "run now" → one short follow-up or a "Started by Bot" Goal with a one-line explanation.
4. Bot writes text without `proactive_report` (forced via instruction in a test Bot) → stays quiet.
5. Set local time outside active hours → generic check does not run; a webhook Trigger fired at the same time still posts.
6. `normal` with budget used → queued; next first check of the day delivers one digest message.
7. Two `urgent` reports with the same `topic_key` within 30 min → second rejected; with `change: 'resolved'` → delivered.
8. Disable the Routine → no more checks.

### 6.9 Known limits

- "Draft, do not send" is enforced by the server for Composio Gmail and Calendar tools (§8.7, implemented 2026-12-12). Other apps (e.g. Slack) and Google accounts on a team's own OAuth client, whose raw token the Bot holds, still rely on the prompt rule.
- Urgency is the Bot's judgment, bounded by dedupe and flood caps; "not urgent" feedback is context, not an automatic threshold.
- Night-time delivery reaches the DM; whether the phone notifies depends on push settings.
- Existing Bots get `UTC` unless the backfill is run with `--time-zone`.

## 7. Phase 2 — Internal signals

Goal: the Bot reacts within minutes to things that already happen inside Ngertiin, instead of waiting for the next hourly check. No new integrations.

### 7.1 Two separate ideas

- **Severity** (`alert` | `info`) is set by the server when a signal is recorded. It only decides **when the Bot wakes up**: `alert` wakes it at any hour, `info` wakes it only inside active hours.
- **Priority** (`urgent` | `normal` | `digest`) is still chosen by the Bot through `proactive_report` and decides **whether it speaks** (§5). A signal never posts a message by itself.

### 7.2 Signal store

New `apps/server/src/lib/agent/proactive-signals.ts`, collection `agent_proactive_signals`:

```ts
type ProactiveSignal = {
  _id: ObjectId
  teamId: string
  ownerId: string
  botSessionId: string            // the Bot whose proactive check consumes it
  kind: ProactiveSignalKind
  severity: 'alert' | 'info'
  topicKey: string                // suggested topic_key, e.g. "routine:<triggerId>"
  summary: string                 // one line, plain text, no secrets
  ref?: { type: 'trigger' | 'goal' | 'card' | 'assignment' | 'channel'; id: string }
  dedupeKey: string               // unique; e.g. "routine_failed:<triggerId>:<fireId>"
  createdAt: Date
  consumedAt?: Date
  consumedBy?: string             // streamId of the check that read it
  expiresAt: Date                 // TTL index, createdAt + 7 days
}
```

Indexes: unique `dedupeKey`; `{ botSessionId: 1, consumedAt: 1, createdAt: 1 }`; TTL on `expiresAt`. Registered in the existing index setup at startup (same place as `setupWorkspaceGoalIndexes`).

`recordProactiveSignal(input)`:

1. Resolve the receiving Bot (§7.4). No Bot → do nothing.
2. Skip when the Bot has no enabled proactive Trigger (the user turned proactivity off).
3. Insert; a duplicate `dedupeKey` is ignored.
4. Call `wakeProactiveCheck(botSessionId, severity)` (§7.5).
5. Never throws into the caller: errors are logged as `agent.proactive.signal_failed`. Callers invoke it with `void`, so a signal can never fail or slow the original action.

### 7.3 Signal sources (fixed list, written by the server)

| Kind | Emitted from | Severity | When |
|---|---|---|---|
| `routine_failed` | `trigger-failed-runs.ts` (failed fire) and `pauseTrigger` in `trigger-executor-authorization.ts` (paused) | `alert` on pause, `info` on a single failure | A user Routine/Trigger run failed or was paused. **Not** emitted for proactive Triggers themselves (no self-wake loop). |
| `goal_blocked` | `workspace-goals.ts` where a report sets `workState: 'blocked'` | `info` | A Goal of this Bot became blocked. |
| ~~`assignment_reported`~~ | — | — | Dropped: `reportAssignment` already delivers the report to the coordinator Bot as a turn, so a signal would wake it twice. |
| `card_changed_by_person` | `workspace-board.ts` → `moveBoardCard`, `addBoardComment`, `updateBoardCard` | `info` | A **person** (not a Bot) moved, commented on or edited a card assigned to this Bot. Bot-made changes are ignored, so Bots cannot ping each other in a loop. |
| `reply_failed` | `reply-failed.ts` → `noteReplyFailed` | `info` | The Bot failed to answer in a Group Chat. |

Not a signal, derived at check time instead: open input requests waiting for the user longer than 24 h (`listOpenInputRequests` in `db/pending-decision.ts`) are added to the proactive turn context as `waitingOnYou: [{ title, since }]`, so the morning check can remind once. The 24 h topic dedupe (§5) prevents daily repeats.

### 7.4 Which Bot receives a signal

`resolveSignalBot({ teamId, ownerId, sessionId })`:

1. If `sessionId` is a Bot session of this owner → that Bot.
2. Else if the session is a Task with a parent Bot (thread/assignment) → that Bot.
3. Else → the owner's Chief of Staff Bot, if one is assigned.
4. Else → no signal (plain Tasks without a Bot keep today's behavior).

### 7.5 Waking the check

`wakeProactiveCheck(botSessionId, severity)` updates the proactive Trigger (`dedupeKey: 'proactive:<botSessionId>'`, `enabled: true`):

- `$set: { 'proactive.wake': { severity: max(existing, new), at: now } }` and pull `heartbeatNextAt` forward to `now + 60 s` when it is later (60 s debounce: a burst of signals becomes one check).
- Rate limits, stored in `proactive.lastSignalWakeAt`: `info` at most once per 10 min; `alert` at most once per 2 min. A limited wake just leaves the signal pending for the next check.
- Never touches a running check (`heartbeatRun` exists); the signal waits for the next one.

Scheduler change in `admitHeartbeat` (extends §6.5 step 1): outside active hours, a check runs only if `proactive.wake.severity === 'alert'`; otherwise it moves to the next in-hours slot as before. The claim clears `proactive.wake`.

### 7.6 Turn context and consumption

- `proactiveTurnContext` adds `signals`: up to 20 pending signals (oldest first) as JSON data (`kind`, `summary`, `topicKey`, `ref`, `createdAt`), plus `wakeReason: 'schedule' | 'signals'`.
- The ids are stored on `heartbeatRun.signalIds` at claim time.
- When the check settles as `quiet` or `reported`, those signals get `consumedAt` / `consumedBy`. On `failed` or a lost run they stay pending and are retried by the next check; they expire after 7 days.
- Instructions addition: "Signals are facts the server observed. Decide whether they matter to the user; most do not. Use the signal's `topicKey` as `topic_key` unless you merge several signals into one topic."

### 7.7 Files

- New: `lib/agent/proactive-signals.ts` (store, `recordProactiveSignal`, `resolveSignalBot`, `wakeProactiveCheck`, `pendingSignals`, `consumeSignals`).
- Changed: `trigger-failed-runs.ts`, `trigger-executor-authorization.ts`, `workspace-goals.ts`, `workspace-board.ts`, `reply-failed.ts` (one `void recordProactiveSignal(...)` call each); `routine-heartbeat-scheduler.ts` (wake rule, `signalIds`); `routine-heartbeat.ts` (consume on settle); `proactive.ts` (context, instructions); `trigger-db-types.ts` (`proactive.wake`, `proactive.lastSignalWakeAt`, `heartbeatRun.signalIds`).

### 7.8 Verification

Automated: `proactive-signals.mongo.test.ts` — dedupe, Bot resolution order, no signal when proactivity is off, wake debounce and rate limits, a running check is not touched, consume, private chat lookup.

Delivery (found during verification): a Bot's DM is a channel, so a proactive turn's final text is not shown there. The proactive check and Bot-started Goal turns are told to `channel_post` into the Bot's private chat (`privateBotChatId`) once `proactive_report` accepts; `channel_post` itself refuses until then.

Real flow:

1. A user Routine on a Bot fails 3 times and pauses at 02:00 local → one check runs at night; the Bot reports `urgent` once ("Routine X paused: sign-in expired").
2. A person moves a card assigned to the Bot at 14:00 → check within ~1 min; usually quiet or one `normal` message.
3. The Bot moves its own card → no signal.
4. Ten Goal blocks within one minute → one check.

### 7.9 Known limits

- Signal routing depends on a Bot existing for the session; plain Tasks without a Bot stay silent.
- Board noise is filtered only by "person vs Bot" and assignment; very active boards may still wake the Bot often, bounded by the 10-minute `info` limit.

## 8. Phase 3 — Gmail and Calendar

Goal: "an email arrived this morning, here is a draft reply" and "your meeting in 30 minutes needs X", without the user setting up any Routine.

### 8.1 Scope

- Only Google accounts connected **through Composio**: `composio_connections` rows with toolkit `gmail` / `googlecalendar`, and personal credentials with `composioAccountId` (`lib/personal-credentials/composio.ts`).
- Out of scope: Google accounts connected with a team's own Google OAuth client (they have their own tokens; push would need Gmail `watch` + Pub/Sub). They still work in the hourly check through normal tools.

### 8.2 Composio facts (checked against Composio API docs, 2026-12-11)

- Webhook subscription per Composio project: `POST /api/v3/webhook_subscriptions` with `webhook_url`, `enabled_events: ["composio.trigger.message", "composio.connected_account.expired"]`, `version: "V3"`.
- Trigger instance per connected account: `POST /api/v3.1/trigger_instances/{slug}/upsert` with `connected_account_id`, `user_id`, `trigger_config`. Delete: `DELETE /api/v3.1/trigger_instances/manage/{triggerId}`.
- Delivery: headers `webhook-id` (stable across retries, use for idempotency), `webhook-timestamp` (unix seconds), `webhook-signature` (`v1,<base64 HMAC-SHA256>` over `${webhook-id}.${webhook-timestamp}.${raw_body}`), `x-composio-webhook-version`. Body: `{ id, type, timestamp, metadata: { trigger_slug, toolkit_slug, trigger_id, connected_account_id, auth_config_id, user_id }, data }`. Any 2xx acknowledges; non-2xx is retried.
- Gmail trigger slug: `GMAIL_NEW_GMAIL_MESSAGE`. A Calendar trigger slug is **not** assumed: check `GET /api/v3/triggers_types?toolkit_slugs=googlecalendar` during implementation; §8.6 uses a server poll so the plan does not depend on it.

### 8.3 Setup (once per deployment)

- New script `apps/server/scripts/composio-webhook-subscription.ts`: lists subscriptions, creates one for `<public server URL>/webhooks/composio` if missing, prints the signing secret once.
- New config `config.byos.composio.webhookSecret` from env `COMPOSIO_WEBHOOK_SECRET`. Without it, Phase 3 is off: no trigger instances are created and the route returns 404.

### 8.4 Trigger instance lifecycle

New `lib/proactive-mail.ts`:

- `ensureMailTrigger(account)`: upsert `GMAIL_NEW_GMAIL_MESSAGE` for the connected account with `user_id = composioIdentity(teamId, userId)`; store the instance id on the row (`Connection.mailTriggerId` / `PersonalCredential.mailTriggerId`).
- Called when a Gmail connection becomes `active` (`refreshComposioConnector`; personal-credential claim of a staged Composio grant).
- `removeMailTrigger(row)`: called before `removeComposioConnector` / `deleteComposioAccount` deletes the account; a 404/410 counts as done.
- Daily reconcile sweep (hourly expiry-sweep pattern): active Gmail accounts without an instance get one; instances whose account is gone get deleted.
- Off switch: per Bot, the proactive Routine detail gets "Watch new email" (default on, stored as `proactive.mail: false` when off). Instances stay; signals for that Bot are simply not recorded.

### 8.5 Webhook route

New `apps/server/src/routes/composio-webhook.ts`, mounted at `POST /webhooks/composio` (public, like `routes/webhooks.ts`):

1. Read the raw body before parsing.
2. Reject (401) when the timestamp is more than 5 minutes off, or no `v1,` signature matches the HMAC (constant-time compare via `timingSafeEqual`).
3. Insert `{ _id: webhook-id, receivedAt }` into `agent_composio_deliveries` (TTL 3 days). Duplicate → `200 { duplicate: true }`.
4. `composio.connected_account.expired` → mark the matching connection `pending` and record a `connection_expired` signal (`info`) for the Bot that uses it.
5. `composio.trigger.message` with `GMAIL_NEW_GMAIL_MESSAGE`: find the account row by `metadata.connected_account_id` **and** check `metadata.user_id === composioIdentity(teamId, userId)`; unknown → `200 { ignored: true }`, so Composio stops retrying.
6. Filter noise server-side: skip labels `SPAM`, `CATEGORY_PROMOTIONS`, `CATEGORY_SOCIAL`, `CATEGORY_UPDATES`, `CATEGORY_FORUMS`, and mail sent by the account itself.
7. Record an `email_received` signal (`info`, `dedupeKey: "email:<messageId>"`, `topicKey: "email:<threadId>"`). Stored summary: sender, subject, a snippet of at most 200 characters and the message/thread ids. Never the body; the Bot reads the full message with its own tools during the check.
8. Respond 200 quickly; the signal store and the wake are the only work.

Receiving Bot for an account: the Chief of Staff Bot if it has access to the account, otherwise the Bot most recently active among those whose conversation credential access selects it (`credentialAccess.composioConnectionIds`, or the owner's personal Google credential under the rule in `lib/claude-code-preview/credential-listing.ts`). Exactly one Bot per account, so two Bots never draft the same reply.

### 8.6 Calendar

- New sweep, every 15 min, only for owners with at least one enabled proactive Trigger and an active Composio Calendar account: `GOOGLECALENDAR_EVENTS_LIST` for the next 60 min through `executeComposioTool`.
- For each event starting in 25–40 min that has other attendees or a description/attachment: record `meeting_soon` (`info`, `dedupeKey: "meeting:<eventId>:<start>"`, `topicKey: "meeting:<eventId>"`). Summary: title, start, attendee count. Events outside active hours produce no signal.
- The first check of the day gets an instruction to look at today's calendar itself (tools), so no separate agenda signal is needed.

### 8.7 Prepare, do not send (server block)

This closes the §6.9 limit for connected apps. During a proactive turn or a Bot-started Goal turn (`isProactiveTurn`), `connector_execute` in `preview-tools/composio.ts` and `POST /teams/:teamId/composio/execute` refuse tools that send or delete on the user's behalf (implemented as a verb rule in `proactiveSendBlocked`: Gmail send/reply/forward/trash/delete/filter/vacation, and every Calendar tool except reads), for example: `GMAIL_SEND_EMAIL`, `GMAIL_REPLY_TO_THREAD`, `GMAIL_SEND_DRAFT`, `GMAIL_FORWARD_MESSAGE`, `GMAIL_MOVE_TO_TRASH`, `GOOGLECALENDAR_CREATE_EVENT`, `GOOGLECALENDAR_DELETE_EVENT`, `GOOGLECALENDAR_UPDATE_EVENT`, `GOOGLECALENDAR_PATCH_EVENT` → `403 proactive_send_blocked` ("Prepare a draft and ask the user"). Drafts (`GMAIL_CREATE_EMAIL_DRAFT`) and reads stay allowed. The exact slugs are confirmed against the Composio tool catalog during implementation. When the user later says "send it" in the DM, that is a human turn, so the block does not apply.

### 8.8 Verification

Automated: signature check (valid, wrong secret, stale timestamp, multiple `v1,` entries), duplicate `webhook-id`, unknown account ignored, `user_id` mismatch ignored, label filter, one receiving Bot per account, send-block only in proactive turns.

Real flow (dev stack with a tunnel URL and a test Gmail account):

1. Connect Gmail through Composio → one trigger instance stored on the row.
2. Send a real email from another address → `email_received` signal, a check within ~1 min, a draft in Gmail drafts and one DM message.
3. Promotions email → no signal.
4. Ask the Bot in the proactive turn context to send (forced test instruction) → `proactive_send_blocked`.
5. Calendar event in 30 min with an attendee → one `meeting_soon` message, not repeated.
6. Disconnect Gmail → instance deleted at Composio.

### 8.9 As implemented (2026-12-12)

- Files: `lib/proactive-mail.ts` (accounts, receiving Bot, trigger lifecycle, delivery store), `lib/proactive-mail-events.ts` (webhook events), `lib/proactive-calendar.ts` (Calendar sweep, daily reconcile), `routes/composio-webhook.ts`, `scripts/composio-webhook-subscription.ts`.
- Signal dedupe keys include the connected account (`email:<accountId>:<messageId>`, `meeting:<accountId>:<eventId>:<start>`): two members invited to one meeting each get their own signal.
- The daily reconcile only subscribes active Gmail accounts that lack an instance. It does not delete unknown instances, because one Composio project may serve several deployments; instances are deleted when their connection is removed.
- Off switch: `proactiveMail` on the Routine PATCH API, "Watch new email" in the Routine detail.

Real flow, 2026-12-12 (dev stack, Composio project, Cloudflare quick tunnel, one Gmail and Calendar Connector):

- Connecting Gmail created one `GMAIL_NEW_GMAIL_MESSAGE` instance; Composio chose `type: webhook` (realtime, no polling interval).
- A work email reached the inbox at 06:06:41 UTC; the signed delivery arrived about 20 s later, became one `email_received` signal for the Bot that selected the Connector, and pulled its check forward. Two `CATEGORY_UPDATES` mails made no signal.
- The check (delayed until the Bot's computer came online) read the mail, saved a reply draft in the same thread, reported `normal` with `topic_key: email:<threadId>`, posted one message with the draft link in the Bot's private chat, and sent nothing.
- `GOOGLECALENDAR_EVENTS_LIST` accepts `calendarId`, `timeMin`, `timeMax`, `singleEvents`, `orderBy` and returns `data.items`. A live `meeting_soon` was not observed (no events in range).
- Found and fixed: a check deferred while the computer was offline counted toward `day.checks` on every reclaim.
- Not changed: a Connector stays `pending` after the Composio sign-in until "Check status" is pressed, so its Gmail trigger is created only then.

The test subscription and trigger instance were deleted afterwards.

### 8.10 Known limits

- Composio-managed Google only; team-OAuth Google accounts get no push.
- Email importance is the Bot's judgment; the server only filters categories.
- Composio polling triggers can lag a few minutes behind the inbox.

## 9. Phase 4 — Dynamic watches

Goal: the Bot (or the user through the Bot) can say what to keep an eye on: "tell me when Budi replies", "watch card ABC-12", "wake me if the deploy Routine fails tonight". Watches only **filter and re-rank signals that Phases 2–3 already produce**. They never add a new event source, a new connection or new access.

### 9.1 Data

New `lib/agent/proactive-watches.ts`, collection `agent_proactive_watches`:

```ts
type ProactiveWatch = {
  _id: ObjectId
  teamId: string
  ownerId: string
  botSessionId: string
  filter: WatchFilter
  reason: string                  // shown to the user, one sentence
  severity: 'alert' | 'info'
  createdBy: 'bot' | 'user'
  confirmedAt?: Date              // a person confirmed an `alert` watch the Bot proposed
  createdAt: Date
  expiresAt: Date                 // required; default +7 days, max +30 days
  lastMatchedAt?: Date
  matchCount: number
}

type WatchFilter =                // zod discriminated union; no free-form regex or code
  | { source: 'email'; from?: string[]; subjectContains?: string; threadId?: string }
  | { source: 'card'; cardId: string }
  | { source: 'goal'; goalId: string }
  | { source: 'routine'; triggerId: string }
  | { source: 'assignment'; assignmentId: string }
  | { source: 'meeting'; titleContains: string }
```

Index `{ botSessionId: 1, 'filter.source': 1, expiresAt: 1 }`; TTL on `expiresAt`.

### 9.2 Matching (inside `recordProactiveSignal`)

1. Load the Bot's unexpired watches for the signal's source.
2. A match sets `signal.watchId`, raises severity to the watch's severity, bumps `lastMatchedAt` / `matchCount`, and adds `watchReason` to the signal shown in the turn context.
3. **Email narrowing**: when the Bot has at least one email watch, unmatched `email_received` signals are stored with `wake: false`. They do not wake the Bot; the next scheduled check reads them as digest material. A watch also overrides the category filter (§8.5 step 6), so "watch the newsletter from X" works.
4. **Alert rule**: a Bot-created watch acts as `info` until a person confirms it (`confirmedAt`). A user-created watch, or one the user confirms in the UI or by replying "yes" in a human turn, may be `alert` and wake the Bot at night.

### 9.3 Tools

In `preview-tools`, next to `proactive_report`, available in every Bot turn (human or proactive):

```
watch_create({ filter, reason, severity?, expires_in_days? }) → { watch_id, expires_at, needs_confirmation }
watch_list() → watches of this Bot
watch_delete({ watch_id })
```

- Scope check before saving: an email filter needs a Gmail account this Bot receives signals for (§8.5); `cardId` must be on a board the owner can read; `goalId` must be run by this Bot (`goalsRunBy`); `triggerId` must belong to the owner; `assignmentId` must be one this Bot assigned.
- Limits: at most 20 active watches per Bot (`429 watch_limit`), at most 5 created per proactive turn.
- In a proactive turn, creating a watch counts as visible work (like starting a Goal, §6.3): the Bot must tell the user in one line, and the user can delete it.

### 9.4 API and UI

- `GET /agent/bots/:sessionId/watches`, `POST .../watches/:id/confirm`, `DELETE .../watches/:id`. Owner only (same check as other Bot management routes).
- Proactive Routine detail: "Watching" list with reason, source, severity, expiry, a **Confirm** button for proposed alerts and **Remove**.
- Indonesian strings in `i18n/locales/id.json`.

### 9.5 Verification

Automated: filter validation per source, scope refusal for another owner's card/goal/trigger, limit 20, Bot-created `alert` acts as `info` until confirmed, email narrowing (matched wakes, unmatched does not), expiry.

Real flow:

1. In the DM: "tell me as soon as budi@… replies" → the Bot creates an email watch and says so.
2. Budi replies → a check within ~1 min and one message; another sender → no wake, only the morning digest.
3. "Wake me if Routine 'Deploy' fails tonight" → an `alert` watch needing confirmation; confirm in the UI; the Routine fails at 01:00 → one urgent message.
4. The watch expires → it disappears from the list and stops matching.

### 9.6 Known limits

- Watches can only point at sources Phases 2–3 cover; "watch this website" still needs a Routine or a webhook Trigger (the Bot should offer one).
- Text filters are simple contains-matches, on purpose.

### 9.7 As implemented (2026-12-12)

- Files: `lib/agent/proactive-watches.ts` (store, filter schema, matching, limits), `preview-tools/watches.ts` (tools, scope checks), matching in `recordProactiveSignal`; emitters pass `match` (sender, subject, thread, meeting title).
- No `assignment` filter: `assignment_reported` was dropped in Phase 2, so there is no signal to match.
- No `createdBy`: every watch comes from the Bot's tools, so an `alert` watch acts as `info` until confirmed in the UI. Confirming by replying "yes" in the chat is not implemented.
- API lives on the proactive Routine (same manage check as "not urgent"): `GET /agent/triggers/:triggerId/proactive/watches`, `POST …/watches/:id/confirm`, `DELETE …/watches/:id`.
- Category mail (promotions, social, updates, forums) is recorded only when a watch matches; spam, drafts and sent mail never are. "Watch new email" off still stops all email signals.
- A watch created in a proactive check (`streamId` on the watch) lets the check speak, like starting a Goal. The per-turn limit counts watches with the same `streamId`.

Real flow, 2026-12-12 (dev stack, the Phase 3 test Bot with its Gmail Connector; no Composio subscription, so mail events were fed to `onGmailMessage` directly, the handler the webhook route calls):

1. A chat message "watch email from budi.tester@…" made the Bot create an email watch (scope check passed through the Gmail account's receiving Bot) and confirm it in one line.
2. A mail from another sender was recorded without moving the check; a promotions mail was filtered; Budi's mail pulled the check to within a minute. The check read both signals, saw `watchReason` and posted one message about Budi's reply.
3. "Wake me if Routine Deploy fails tonight" created an `alert` watch with `needs_confirmation`. Confirmed through the API the UI button calls; with active hours set to 21–08, a paused-Routine signal woke the check outside active hours and the Bot delivered one `urgent` message.
4. An expired watch dropped out of the list and was removed by the TTL index. Delete and the "not a proactive Routine" refusal (400) answered as designed.

Found and fixed: the Bot told the user to confirm in the watched Routine's detail; the tool description and result now name the Proactive check-ins Routine.

## 10. Order of work

**Phase 1** (§6):

1. Policy module and priority rules (§6.1)
2. `proactive_report` tool and server-enforced visibility (§6.2–6.3)
3. Proactive Routine per Bot, active hours, backfill (§6.4)
4. Scheduler gate and digest (§6.5)
5. Bot-started Goals (§6.6)
6. Docs and real-flow verification (§6.7–6.8)

**Phase 2** (§7), after Phase 1 is verified:

7. Signal store, Bot resolution and wake with debounce/rate limits (§7.2, §7.4, §7.5)
8. Scheduler wake rule, turn context and consumption (§7.5–7.6)
9. Emitters, one source at a time: routines, Goals, assignments, Board, reply failures (§7.3)
10. Docs ("What wakes a Bot") and verification (§7.8)

**Phase 3** (§8), needs a public URL and a Composio project:

11. Subscription script, config and webhook route with signature check and dedupe (§8.3, §8.5)
12. Gmail trigger lifecycle and reconcile sweep (§8.4)
13. Send block in proactive turns (§8.7); this can ship earlier, right after Phase 1
14. Calendar poll (§8.6)
15. Docs ("Email and calendar") and verification (§8.8)

**Phase 4** (§9):

16. Watch store, filter schema and matching in `recordProactiveSignal` (§9.1–9.2)
17. Tools with scope checks and limits (§9.3)
18. API, UI and confirmation (§9.4)
19. Docs ("Watches") and verification (§9.5)

Each phase ships on its own and leaves the product working. Commits only on request, each with an explicit path list (`git commit -m "…" -- <paths>`).
