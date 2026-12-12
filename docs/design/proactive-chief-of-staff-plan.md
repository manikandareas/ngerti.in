# Proactive Bots through the Chief of Staff

Implementation plan · 2026-12-12 · Implemented on `feat/proactive` · rollout pending

Based on [Proactive Bots, Phases 1–4](proactive-bots-plan.md) and the review of
`feat/proactive` at `af6ea6fc`. This document governs the Chief of Staff implementation.
The examples and acceptance checks below describe expected behavior.

## 1. The experience

Each account has exactly one Chief of Staff across its workspaces. Specialists continue their
own work. The owner receives unsolicited updates in the Chief's existing private
chat, can see who did the work and can reply there or open the source.

> **Bily · Chief of Staff**
>
> Maya found a rise in cloud costs. Luna has four papers ready for your review.
> Your meeting starts at 10 AM.
>
> **Open Maya's analysis** · **Discuss with Luna**
>
> **Owner**
>
> Ask Maya to find out what changed and suggest savings.

The Chief uses the referenced report to delegate to Maya. Maya keeps her own
credentials, memory, task and evidence. The owner sees progress in the existing
delegation flow. A direct question to Luna still gets a direct answer from Luna.

| Origin | Who works | Where the owner hears about it |
| --- | --- | --- |
| Scheduled or signal-driven proactive check | Source Bot, including the Chief itself | Chief DM, when eligible |
| Bot-started Goal continuation | Goal executor | Chief DM for updates. Progress stays in the source Goals panel |
| Goal or Watch created autonomously | Source Bot | One attributed notice in the Chief DM with Stop or Remove |
| Human conversation, including a Watch request | Bot addressed by the person | Original conversation |
| User-created Routine, webhook, human-started Goal, group or assignment | Existing executor | Existing destination and rules |
| Check now on a proactive Routine | Selected Bot, immediately | Run status on the Routine. Any finding goes to the Chief DM immediately |

Check now bypasses speaking hours and budgets for that request. An empty check
stays quiet. Manual execution grants no new permission to send mail or publish.
A Watch or Goal notice is a durable responsibility receipt. Bundle it with its
report, or deliver a short receipt if there is none. Keep Stop and Remove available
on the source even while delivery is delayed.

## 2. Ownership and routing

```text
Specialist checks, Chief's own check, Bot-started Goals
        |  proactive_report or a server-recorded responsibility change
        v
Owner-scoped reports  (teamId, ownerId, sourceBotId, source reference)
        |
        +-- urgent / requested check ----> server formats immediately ----+
        +-- normal ----------------------> short batch within budget ----+
        +-- digest / normal overflow ----> first active-hours briefing --+
                                                                         |
                                 validate current Chief and private DM <--+
                                                |
                                persisted message + delivery receipt
                                                |
                            owner reply -> Chief -> existing delegation
```

**One audience per `(teamId, ownerId)`.** A workspace is a team in storage.
Never combine workspaces, even when a person has the same email or computer.
The source owns sensing, tool access, Goal progress, Watch matching and topic
feedback. The owner's settings govern the speaking schedule, message budget and digest.
The server owns routing, permission checks, persistence and retries. The Chief
can organize eligible summaries. It cannot grant delivery or access.

### One Chief per account, one private destination per workspace

- Store the selected Chief identity and a monotonic `chiefRevision` once per
  account. A workspace session represents that identity locally. Selecting
  a different Chief in any sidebar replaces the account selection. Only
  the identity follows the account. Keep instructions, history, memory,
  assignments, credentials, grants and delivery state scoped to the workspace.
- Introduce one owner settings record keyed uniquely by `(teamId, ownerId)`.
  Bind it to the account's current Chief identity and `chiefRevision`.
  Store `chiefBotId`, `dmChannelId`, a monotonic `revision`, IANA `timeZone`,
  `activeHours` and local-day delivery counters. Keep Bot session and channel
  IDs distinct. No selection by recent activity or arbitrary `findOne`.
- In [bot-management.ts](../../apps/server/src/lib/agent/bot-management.ts),
  make this binding authoritative for Chief permissions as well as delivery.
  Keep `isChiefOfStaff` as a synchronized projection for existing readers.
  In one transaction, verify the signed-in owner and team, compare the account
  revision, replace the selection, update both local Bot roles, bind the new
  private channel and record the change. Invalidate other workspace projections
  immediately by revision. Rebind them idempotently to private local sessions
  without copying data or granting access to a new workspace. Check the live
  account revision on privileged actions and delivery. Hold pending reports
  during repair. Prompt, routing, list and sidebar consumers ignore stale flags.
  Reject stale concurrent replacements and refresh both Bot rows.
- On workspace creation, invitation acceptance and first entry, run an idempotent
  owner setup. Reuse [Bot creation](../../apps/server/src/lib/agent/bots.ts),
  the coordination starter and [Bot onboarding](../../apps/server/src/lib/agent/bot-onboarding.ts).
  Create the dedicated Chief identity once during account onboarding. Subsequent
  workspace joins reuse it and ensure a local session and DM. Reserve stable IDs
  before creating either so retries resume the same setup. Return the bound DM
  to [NewChatButton](../../apps/web/src/components/sidebar/NewChatButton.tsx)
  so the current separate channel creation step cannot create a second one.
  Do not silently promote a specialist or let a Bot grant itself this role.
- A missing runtime or provider leaves the Chief in setup with its chat available.
  Start the introduction once the selected runtime is usable. Do not provision
  new billing, run a model, bypass team restrictions or grant connections to
  complete setup. A viewer gets a private destination without additional
  scheduling privileges. Present setup or repair status only to the owner.
- Replace standalone demotion of the sole Chief with **Change Chief of Staff**.
  Apply the same replacement rule to archive, delete, removal of Bot identity
  and archive via its DM. Restore never reclaims the role automatically.
  Preserve old conversations. Transfer pending reports and owner settings by
  resolving the current binding at delivery. Never copy old transcripts.
- Reuse `isBotChat` in [archive.ts](../../apps/server/src/lib/agent/db/archive.ts)
  and additionally require the bound owner, team and sole Chief Bot, explicit
  `generalAccess: 'none'`, no other people, no group, no external bridge and no
  archive. Missing access on legacy channels means team access. If a previous
  chat is unsafe, create a clean private channel. Never narrow someone else's
  shared chat in place. Keep chats containing private briefings private even
  after replacement. Start a separate group for sharing.
- Enforce privacy on invitation, general access, extra Bot, group conversion,
  external binding and read paths. Recheck just before append. If the binding
  is unavailable, hold pending reports, repair idempotently and show a private
  delivery warning. Never fall back to the specialist transcript or a group.
  A valid DM can receive a server-authored alert while the Chief runtime is offline.
- A private channel alone is insufficient if the Chief's underlying session
  exposes its history to others. Require a private execution session for the
  Chief and keep report context out of shared sessions, group responses and
  broad memory. Offer a fresh dedicated Chief when a legacy Bot is shared.
  If private composition is unavailable, use the server formatter for a
  verified private destination.

## 3. Source turns and permissions

### Change the report contract and retire direct publication

Update [routine-heartbeat.ts](../../apps/server/src/lib/agent/routine-heartbeat.ts),
[the report tool](../../apps/server/src/lib/claude-code-preview/preview-tools/goals.ts),
the heartbeat and Goal schedulers, saved instructions and live context together.

- Keep `priority`, `topic_key`, `summary` and optional `change`. The summary is
  short owner-facing text. The server derives source, actor, stream, team, Goal,
  Routine and eligible references. Never accept a destination, permission,
  sender, credential or arbitrary action URL from the model.
- Replace the instruction to post when `deliver: true` with a receipt such as
  `{ status: "recorded" | "duplicate" | "suppressed", deliver: false }`.
  The server handles publication. A recorded report may still be pending.
  A storage failure is retryable and must not consume the source signals.
  Checks finish quietly. Goal turns still call `report_goal` and settle.
- Persist an attributed notice when an autonomous Goal or Watch is created,
  even if the model never reports. Bind it to the committed resource and
  source stream, reconcile incomplete writes, and combine a matching report
  before sending. Keep per-Bot Goal and Watch limits and human confirmation
  of proposed alert Watches. A notice never unlocks arbitrary posts.
- Remove `proactiveDeliveryLine`, output-text detection of `deliver: true`,
  and visibility exceptions based on a new Goal or Watch. Audit
  [run-frames.ts](../../apps/server/src/routes/agent/run-frames.ts),
  [chat-preview-finish.ts](../../apps/server/src/routes/agent/chat-preview-finish.ts),
  pause, error, steering and resume. A hidden source run cannot publish text,
  cards or tool output through an alternate path. Preserve real approval and
  failure state in the existing protected controls. Never auto-approve.
  Keep human input and its reply in the human conversation.

### Verify the turn before any restricted action

Use one server-side resolver for the channel, decision, connector and personal
credential paths. Compare current membership, owner, actor, conversation, turn key
where available and active stream against the durable run and heartbeat or Goal
binding. Persist origin across replica changes, retries and continuation. An
unknown binding or read error blocks restricted actions and publication until
verified. A missing heartbeat alone does not establish a human turn.

| Action | Proactive check or Bot-started Goal | Verified human turn |
| --- | --- | --- |
| Authorized reads and Gmail drafts | Allowed under current grants | Existing policy |
| Gmail sends, deletes and Calendar mutations | Refused on both Composio paths, including after report acceptance | Existing policy |
| Direct channel post, create, external post or specialist chat publication | Refused. Only the delivery service appends the briefing | Existing policy |
| Ask for a decision | Report a need for input to the Chief. Use the existing trusted decision flow for the actual decision | Existing policy |

Keep existing automation rules for verified unrelated turns. No new universal
approval step. This covers app-owned tools. Preserve the existing limitations
for raw third-party tokens and other external apps in the baseline plan.

### Recheck source access and minimize data

- In [workspace-board.ts](../../apps/server/src/lib/agent/workspace-board.ts),
  check the current board with `requireBoard` as the receiving owner on emit
  and before use. Re-read the card after a move or reassignment. Do not forward
  denied facts to a different Bot.
- Recheck membership, current account selection, connection status, scope,
  archive and enabled sensing before Gmail ingestion and Calendar polling.
  Keep one eligible receiver per account. The delivery Chief gains no
  credential access. Require the Composio key and webhook secret for Phase 3
  sweeps, subscriptions and intake. Ordinary tools retain their own enablement.
- Retain server-private source references to verify access again before
  summarization, delivery and follow-up. For a combined summary, invalidate
  and rebuild it if a contributing source loses access. Exclude raw message
  bodies, prompts, tool traces, tokens and private memory. Treat source text
  as untrusted data. Keep logs free of report content.
- Replace the `...rest` exposure in [the Trigger serializer](../../apps/server/src/lib/agent/trigger-service/shared.ts)
  with an explicit proactive projection. Viewers see only safe schedule
  information. Owners see permitted controls and recent actionable alerts.
  Never serialize the digest, broad topic history, signal IDs, counters, leases
  or hidden prompts. Apply to list, detail, mutations, history and event payloads.

## 4. Durable reports and delivery

Use the existing MongoDB, scheduler, run admission and chat event infrastructure.
Do not introduce a second runtime, a broker or an assignment for every report.
Proposed storage separates the pending work from its visible message.

| Record | Required fields and constraints |
| --- | --- |
| `agent_chief_selections` | Unique account owner. Selected identity and Chief revision. Only a signed-in owner can replace the selection |
| `agent_proactive_owners` | Unique team and owner. Setup status, delivery version, local binding, Chief revision, settings revision, last briefing day and normal budget state. Preserve counters across Chief changes |
| `agent_proactive_reports` | Team, owner, source Bot, stable occurrence, kind, topic, change, requested priority, owner-safe summary, private source refs, created time, eligibility, status and optional delivery ID. Unique scoped occurrence key. Index pending work by scope, status and eligible time |
| `agent_proactive_deliveries` | Team, owner, stable delivery ID, report IDs, kind, local day, binding revision, destination, message ID, state, lease token and deadline, retry time and persisted time. Unique scoped delivery ID and unique morning briefing per owner and local day. Index due and expired claims |

A source occurrence uses a stable server identity such as the check occurrence
or Goal wake plus topic and change, or a created resource ID. Repeated tool
calls for the same fact return the original receipt. Separate retry idempotency
from topic deduplication. Namespace topics by source Bot unless the server can
prove a shared event identity, such as the same account and meeting occurrence.
Never deduplicate unrelated Bots just because each used `deadline`.

### Delivery lifecycle

1. **Record.** Verify the active source. Atomically insert the report and bind
   it to the source occurrence. Keep a durable record before acknowledging the
   tool. Reconcile ambiguous results by occurrence key. Source settlement
   consumes only its claimed signals on success. A quiet check with no finding
   creates no report. A failed or lost check leaves unconsumed signals pending.
2. **Select.** A scheduler worker claims eligible rows for exactly one owner.
   Atomically reserve the relevant budget slot and report IDs, recording a
   fixed batch and delivery ID in the same transaction. Concurrent workers
   cannot claim the same reports or spend the last slot twice. New reports
   arriving after selection stay pending. Prioritize urgent work independently
   from a slow briefing. Apply feedback and dedupe before composing.
3. **Compose.** Render one attributed finding directly. For a multi-source
   briefing the Chief may run once through existing admission on the selected
   connection with only the chosen summaries. Use a bounded, read-only
   composition turn with no posts, tools with side effects, recursive reports,
   Goals or Watches. Validate references against the batch. On timeout, busy
   runtime or invalid output, use a deterministic localized list. Urgent
   delivery never waits for this turn. No model call for an empty batch.
4. **Persist.** Revalidate scope, authorization, current binding and lease.
   Use a stable message ID derived from the delivery ID. Commit the message,
   report acknowledgements, delivery receipt, topic state and budget together.
   Only those report IDs leave the pending queue. A stale lease cannot commit.
   The server renders source attribution and safe links. Identify automatic
   alerts as relayed updates, never claim the Chief personally verified them.
5. **Announce and recover.** After commit, drive chat activity, unread state,
   realtime updates and notifications through existing mechanisms, deduplicated
   by delivery ID. Do not wake the Chief or specialists from this append. A
   person's reply still wakes the Chief. Recovery checks the durable receipt
   and original destination before retrying. Replay missing notifications
   without repeating the chat message. Release abandoned reservations on
   definite failure, retry with backoff, and surface unresolved delivery
   failures privately. Do not expire pending or uncertain reports silently.

**Implementation constraint.** [postChannelMessage](../../apps/server/src/lib/agent/channel-chat.ts)
includes wake side effects. [appendTranscriptMessages](../../apps/server/src/lib/agent/db/transcript.ts)
takes a transcript lock, and [message uniqueness](../../apps/server/src/lib/agent/db/events.ts)
is per conversation. A retry in another DM can therefore duplicate a message.
Add a server-only append path that reuses the lock and message formatting, threads
the existing Mongo session through the required writes and defers side effects
until commit. Use conditional writes on the account selection, current owner revision and private
channel so replacement or sharing races cannot slip past a read. Never run
provider calls inside a transaction. A replacement that wins before commit
rebinds the unsent batch. A committed message stays in the old private chat
and is never sent again. Keep private routing receipts available for the
lifetime of the corresponding message. Minimize duplicate summary storage
after delivery and honor existing deletion rules.

## 5. Speaking policy and reliable sensing

| Kind | Server decision |
| --- | --- |
| Urgent | Send immediately, including at night. No six-per-day ceiling. Suppress unchanged repeats. Within 30 minutes only a genuine transition to worse or resolved can bypass the window. Suppress identical transitions. A distinct incident remains eligible |
| Normal | During active hours, group related items into one post. Default to three normal posts per owner per local day across all Bots. Queue excess, out-of-hours items and recent unchanged topics for the next briefing |
| Digest | One combined message on the first eligible in-hours delivery cycle when material exists. Count it separately from the normal allowance. Include eligible follow-ups and reminders. Never send an empty greeting |
| Manual check or responsibility receipt | Keep the requested check immediate. Bundle source-linked responsibility notices once per originating turn. Use active hours for non-urgent notices and include them in the next in-hours batch even if normal slots are spent. Never allow a model to self-declare this exemption |
| No useful finding | No message, no Chief turn and no budget spent |

**Proposed tuning defaults.** Start with a 60-second normal batching window,
a 24-hour normal topic window and 08:00–21:00 local speaking hours. The
batch window is separate from signal debounce. Preserve overnight ranges
and IANA zone handling. Use owner-local dates across daylight-saving changes.
A settings change must not reset spent slots or reopen a delivered briefing.

- Schedule morning delivery from the owner's clock even if the Chief's own
  proactive check is off or its device is offline. Track the first eligible
  active-hours cycle separately from `day.checks`. Night alerts and manual
  checks cannot consume it. Close each morning selection with a cutoff.
  Late items remain for the next eligible batch. A failed morning delivery
  retains its batch for recovery. Reserve `digest:` for the server. No
  model-supplied key may clear the queue or bypass priority checks.
- Marking **Not urgent** records feedback against the original source and topic.
  Pass it to future checks as context. Do not automatically demote a worsening
  incident. For a combined message let the owner choose the relevant item.
- Retain the per-Bot hourly check, signal claim, offline deferral, Watch
  confirmation and Goal caps. Use owner hours for generic check scheduling,
  including the Calendar window. User-created monitoring and Goal work keep
  their own schedules. Turning off a Bot's check stops that source's sensing.
  Turning off the Chief's own check does not silence other Bots. Existing
  Goals have their own Stop action.
- In [the heartbeat scheduler](../../apps/server/src/lib/agent/routine-heartbeat-scheduler.ts),
  protect all work after session reservation with guaranteed release. Transfer
  ownership once to the producer and release on every preparation, registration
  and execution failure. Count only dispatched checks. Restore an unstarted
  alert wake when deferring offline work so the night exception survives.
- In [signal recording](../../apps/server/src/lib/agent/proactive-signals.ts),
  keep separate last-wake times for info (10 minutes) and alert (2 minutes).
  Atomically raise a pending info wake to alert and retain the earlier due
  time. Respect the alert interval independently. A limited alert stays
  pending for the next permitted alert wake. Never overwrite a running claim.
  Ensure the next batch includes the alert that woke it even with a backlog.
- Evaluate all matching Watches. Highest effective severity wins, then
  specificity and stable creation order. An unconfirmed alert acts as info.
  Do not lower native severity. Count each matching Watch once per inserted
  event, issue one wake and preserve unmatched email narrowing.
- Use [listOpenInputRequests](../../apps/server/src/lib/agent/db/pending-decision.ts)
  for `waitingOnYou`. Include only owner-scoped questions older than 24 hours
  that remain open, unsnoozed and unanswered, excluding queued answers.
  Recheck before delivery. Carry a safe title and time, never secret fields.
  Deduplicate reminders by stable request ID. Link back to the original card.

## 6. Reply, delegation and controls

1. Store a private mapping from each delivered message and item to the source
   Bot and relevant Goal, Watch, Routine, card or artifact. Use the existing
   channel reply ID to look it up in the correct owner and team. Never trust
   quoted text, model-supplied identity or display names as authority.
2. Explicit replies and item actions take precedence. With an unquoted reply,
   use recent visible context only if the reference is unambiguous. If two
   reports could fit “ask them to handle it”, ask one short clarification.
   Revalidate access. A removed specialist or unavailable artifact stays
   unavailable. Never silently switch to another Bot or connection.
3. For an actual owner request reuse [Bot assignments](../../apps/server/src/lib/agent/bot-assignments.ts)
   and the delegation timeline. Preserve the requesting message ID for
   idempotency. A report alone grants no permission to act. Existing assignment
   reports continue through their coordinator without a second proactive wake.
4. Keep one ordinary DM in Chats with compact source labels and optional
   **Open source**, **Discuss**, **Stop Goal**, **Confirm** or **Remove** actions
   as applicable. Resolve links on the server and recheck each action under
   the signed-in owner. Do not expose internal IDs in the copy. A combined
   digest remains a single message.
5. Put communication hours and timezone in the Chief's details using owner
   settings independent of its Routine. Retain per-source controls for
   check-ins, email and Watches in [Routine details](../../apps/web/src/components/agent/summary/ChatSummaryTriggers.tsx).
   Show where reports arrive. Use one owner-only settings read and a
   revision-checked update under the existing team API. Avoid multiple copies
   of editable speaking hours. Update English and Indonesian copy, web types,
   sidebar role changes and user docs together. No separate inbox or dashboard.

### Select or replace the Chief from the Bot sidebar

- Keep the [Bot sidebar dropdown](../../apps/web/src/components/sidebar/item-context-menu.tsx)
  as the primary entry point. Resolve a Bot chat row to its underlying Bot ID.
  Only offer eligible, active, privately owned top-level Bots. Exclude Tasks,
  groups, other members' Bots and shared execution sessions.
- On a specialist, **Make Chief of Staff** selects that Bot directly. On the
  current Chief, **Change Chief of Staff…** opens a picker of eligible Bots.
  Remove **Demote to Bot**. If there are no candidates, offer **Create Bot**
  and return to the picker. Creating a Bot alone never changes the selection.
- Both paths use the same confirmation, for example “Replace Bily with Luna
  as Chief of Staff for your account? Bily will remain a Bot. New proactive
  updates will go to Luna in each workspace.” Use **Cancel** and **Replace**.
  Keep the current chat open and update both crown badges after success.
  On conflict refresh the selection and show the actual Chief. No intermediate
  state with two Chiefs or none. Initial selection during repair uses
  **Make Chief of Staff** without referring to a previous Bot.
- Remove both **Help me coordinate work** and **Chief of Staff** toggles from
  Create Bot. New Bots start as specialists. Keep ordinary Task planning and
  follow-up available to specialists. Apply team coordination instructions
  from the live Chief role on promotion, including for existing Bots. Preserve
  custom instructions and existing work when the role moves. Remove the
  independent role toggle in [Edit Bot](../../apps/web/src/components/secondary-sidebar/EditBotDialog.tsx).
  Settings can expose preferences without requiring a trip there to switch.

### API boundary

| Team-relative operation | Server contract |
| --- | --- |
| `GET /agent/proactive` | Derive owner from the signed-in session. Return setup status, current Chief and DM, Chief and settings revisions, timezone, hours and an actionable delivery warning when needed |
| `PATCH /agent/proactive` | Accept only `expectedRevision`, `timeZone` and `activeHours`. Validate the whole effective range, recompute future checks and return the updated view. A stale write returns 409 |
| Existing `PATCH /agent/conversations/:sessionId/chief-of-staff` | Target the selected Bot, require `expectedChiefRevision` and replace the account selection atomically. Reject standalone demotion and direct role grants through Bot creation. Return the authoritative selection and local binding to refresh the sidebar |
| `POST /agent/proactive/introduction` | Bind a specifically chosen private runtime and connection to the current Chief revision. Start the pending introduction once |
| `GET` and `POST /agent/proactive/messages/:channelId/:messageId` | Return available actions or act on an item in the signed-in owner's protected conversation. Never use the quoted text as authority |
| Existing Goal, Watch and feedback actions | Resolve the selected message item through the private mapping. Apply existing ownership, revision and confirmation checks to the original resource |

After cutover, reject per-Trigger edits to proactive hours and timezone with
an actionable owner-settings response. Leave other Routine types unchanged.
Never accept owner, destination or source overrides in the settings payload.

## 7. Implementation order and cutover

| Batch | Work and exit condition |
| --- | --- |
| 1. Contain current risks | Fix fail-open run checks, private destination and Trigger projection, source access and reservation leaks first. Share the scoped Routine filter across checks, Watches and signals. Keep enabled and live-stream predicates explicit at each call site. Prove denied paths have zero external effects |
| 2. Establish owner identity | Add indexed settings, authorized setup and replacement, protected DM and onboarding. Wire creation, role changes, archive, restore and sidebar. Race two setup requests and two replacements. Exactly one valid binding survives |
| 3. Build the delivery path | Implement durable reports, leases, server-only append, immediate urgent delivery, recovery and source references. Register indexes at server startup and workers under existing scheduler startup and shutdown. Exercise with synthetic reports before enabling real producers |
| 4. Implement policy and sensing | Add owner budgets, batching, morning selection, fallback formatting, feedback, pending reminders, alert escalation, Watch precedence and Phase 3 configuration checks. Prove timing and replay cases with controlled clocks and MongoDB |
| 5. Switch production code paths | Change source tools, saved prompts, Goal continuations, UI actions and owner reply handling together. Enable one delivery path per owner. Verify the full flow with a disposable workspace before wider rollout |
| 6. Finish migration | Reconcile old queues and pending sends, remove obsolete direct delivery and per-Bot speaking fields after verification. Update user docs and integration notes. Follow [contribution guidance](../../apps/docs/developers/contributing.mdx) for authorized sign-off. Earlier unsigned commits require the contributor's own disposition. Do not rewrite history during implementation |

### Operator commands

From `apps/server`, run `bun scripts/backfill-proactive-owners.ts` for a
read-only inventory. Resolve active runs before cutover. After compatible
workers are running, use `bun scripts/backfill-proactive-owners.ts --apply`
to provision each eligible membership and import pending reports. Repeating
the command resumes held work. Conflicting appointments wait for the owner's
sidebar selection. An owner can also complete setup on first entry.

Set `PROACTIVE_PUBLICATION_PAUSED=true` on all publishing processes and
restart them to pause new delivery. Preserve reports and receipts during
reconciliation. Remove the flag and restart compatible workers to resume.
Briefings use the deterministic formatter, including when the Chief is
offline. No model or provider is required to publish a briefing.

### Existing workspaces

- Begin with a read-only inventory by team and owner. Count missing, single,
  multiple and archived Chiefs, unsafe DMs, missing runtimes, differing zones,
  pending digests and active runs. Provide a dry run and a resumable,
  idempotent backfill. Do not print private content. Preserve existing data.
- Reconcile legacy roles across the account before provisioning local DMs.
  Reuse the sole eligible Chief. For zero, provision a dedicated Chief.
  For multiple legacy Chiefs, ask the owner to choose via the sidebar and
  hold reports until resolved. Do not arbitrarily elevate or demote a Bot.
  Do not start a model just to migrate. Use the Chief's existing valid zone
  and hours first, then a verified owner preference or browser zone, then
  UTC with a visible correction option. Surface differing legacy schedules.
- Import pending digest items once using stable source and item identities.
  Retain origin, recent dedupe history and source feedback. Seed today's
  normal spend from current-day deliveries across sources up to the owner
  limit. Preserve any briefing already delivered today. Quarantine legacy
  items whose private scope cannot be verified. Normalize previous single
  wake timestamps without suppressing the first new alert.
- Deploy compatible readers and workers before switching writers. Fence new
  proactive admissions per owner, drain or reconcile old runs, then change
  the owner delivery version atomically. Replace known generated prompts and
  preserve user-authored text. Server enforcement prevails over stale prompts.
  Never run old and new publication for the same occurrence. After cutover,
  a failure holds reports for retry. Never fall back to direct Bot posting.
- Rollback pauses new proactive publication, retains receipts and queues,
  and reconciles in-flight messages before resuming a compatible worker.
  Keep human chat operational. Use Git and verified backups for code and
  data recovery. Do not restore a route that exposes private summaries.

## 8. Acceptance scenarios

Use focused policy checks, MongoDB with competing workers and fault injection,
then a signed-in browser against the real API. Use disposable identities and
controlled connected accounts. Record which flows actually ran. Local policy
checks alone cannot establish provider behavior or notification delivery.

| Scenario | Expected observation |
| --- | --- |
| New owner joins twice, starts without a runtime, then connects one | One Chief, one safe DM, one introduction, no silent provider choice |
| Create a specialist, cancel replacement, then switch using each sidebar path | Neither creation toggle appears. Cancel preserves the selection. Both paths move the crown atomically, retain prior chats and direct future updates to the chosen Chief |
| Two workspaces race to replace the Chief, then reopen both sidebars | One account selection wins. Both workspaces show that identity. Old privileges expire immediately, and each workspace keeps its own private DM and pending reports |
| Two owners and two workspaces, including a shared specialist | No cross-owner or cross-team reports, feedback, action links or counters. Viewer API and UI contain no private summary |
| Legacy team-readable chat, group with one Bot, Slack channel, invite during delivery | No private post or historical disclosure. Only the protected Chief DM qualifies |
| Chief replaced during append, worker crashes before or after commit | One visible message across both DMs, one budget charge, pending items recover, old role loses management |
| Ten Bots report, including the Chief | At most three normal posts per local day, one morning digest, no duplicate specialist post or self-wake loop |
| Chief offline, six previous incidents, a new incident at 02:00 | Immediate attributed alert in the Chief DM without a Chief model call. Morning delivery still runs |
| Info at 01:00, confirmed alert 30 seconds later, overlapping Watches | Earlier wake retained, severity raised, one check. Offline deferral and a backlog do not lose the alert |
| Invalid digest key, duplicate submission, failed post, new item during retry | No bypass or lost item. One committed batch, remaining reports still eligible |
| Wrapped active hours, timezone change, normal budget exhausted, manual check | No reset exploit or duplicate morning delivery. Explicit check is immediate and empty work stays silent |
| User marks an alert as low priority, then incident worsens | Original Bot receives context. A genuine escalation remains eligible |
| Board moved, account disconnected, member removed, webhook secret absent | No unauthorized data in context or delivery. Phase 3 intake and polling stop without disabling ordinary user tools |
| Missing or stale run identity, hidden tool output, failed context query | No send, group post or leaked frames. A subsequent human message runs without restarting the server |
| Bot creates a Goal or Watch, user stops it from the Chief DM | One attributed notice, action targets only that resource, no general permission to speak |
| Open question older than 24 hours, snoozed or queued answer | Only the unresolved eligible question appears. Answering removes it from future reminders |
| Reply to Maya inside a combined briefing, ambiguous follow-up, direct question to Luna | One assignment to Maya, one clarification when needed, direct answer from Luna. Existing group and Routine destinations unchanged |

**Release boundary.** Verify the example from section 1, a night alert with the
Chief offline and a replacement during delivery end to end. Check persisted
messages and receipts as well as the browser. Report provider and push coverage
separately. No milestone or deployment is implied by this plan.
