# Flow and Code implementation plan

**Status — planned, 12 December 2026.** Ngertiin baseline `66b65d1a`. All delivery items below are open. This document records the agreed product direction and proposes the implementation sequence. Existing Project acceptance covers the earlier scope only.

**Outcome.** In Flow, a person can ask a Bot to continue a specific fix, answer the agent's question and review the result without leaving the conversation. In Code, the same work opens at its live Task, checkout and relevant file or diff. A developer can also start directly with a harness. Switching views never starts, duplicates or cancels work.

**First usable slice.** Select a Project, start one Task, switch to a Bot, mention that Task, send a follow-up, answer a request once, open the resulting change beside the conversation, then return to the original Bot draft. Prove this against a real host before expanding the tool catalog.

| Read this first | Purpose |
| --- | --- |
| [Product decisions](#product-decisions) | Fixed scope and intentional differences from T3 Code |
| [Code workspace](#code-workspace) | Right panel, details, terminal and isolation from the Flow redesign |
| [Shared behavior](#shared-behavior) | Routing, identity, drafts, dispatch, decisions and recovery |
| [Delivery sequence](#delivery-sequence) | Ordered work, dependencies, implementation locations and exit checks |
| [Verification and rollout](#verification-and-rollout) | Real user journeys, failure cases and rollback |
| [Coverage and sources](#coverage-and-sources) | Upstream mapping and explicit scope boundaries |

## Product decisions

| Area | Agreed behavior |
| --- | --- |
| Modes | Show **Flow / Code** to everyone in the main sidebar. Start in Flow on first use. Remember the user's last mode and restore each mode independently. |
| Flow | Home, Bots, groups, non-project Tasks and everyday work stay approachable. Keep shared Inbox, search, Board, Archive, Marketplace, account and team navigation reachable. Remove the project tree and project creation controls from the everyday list. |
| Code | Follow T3 Code across the working day, including shortcuts, context menus, keyboard focus, intermediate states, recovery and background work. Use Ngertiin's sidebar geometry, visual language, typography, tokens, motion, localization, Paper and Ink. |
| Entry | Every new Code Task requires a **selected registered Project or repository** on an authorized Computer. No scratch, no “No project”, no unbound Code send. A project filter can supply the visible selection. A reference to a Project in prose cannot silently change the checkout. |
| Ownership | Direct harness is the default. A persistent Bot is optional. Users can open Bot-created work directly. Bots can create work, continue an existing Task, monitor it, review and request revisions within their authority. |
| Workspace | Use the T3 Code pattern for the entire Code right side. Keep the Bot and ordinary Task secondary-sidebar redesign in a **separate future worktree**. It is neither a prerequisite nor part of this implementation. |
| Checkout | Start in the current checkout by default. Offer new and existing worktrees explicitly. Expose the isolation and effective cost of multi-model execution before sending. Never silently change the user's checkout or provider. |
| Follow-up | Adopt Steer, Queue, Stop with held queue, and Resume for Code. Editing can fork, rewind conversation, or rewind with eligible files. Each action reports its actual scope. |
| Integration | A single `@` picker spans Bots, Projects, Flow Tasks and Code Tasks. Flow, Inbox and Code can act on the same pending request and show the same outcome. A mention by itself is a reference. |
| Visibility | Expose useful technical progress and reviewable results in Code. Keep system prompts, hidden reasoning, raw harness observations, internal commands, credentials and private handoff instructions out of product messages. |

The target is broad feature and interaction parity with the pinned T3 Code reference. Apply the decisions above even when upstream offers different behavior. Preserve Ngertiin's existing Team, Bot, channel, Task, Run, Project, Computer, Goal, Routine, permission, billing and recovery responsibilities.

## Code workspace

### Boundary with the other worktree

The current [conversation surface](../apps/web/src/app/workspace/WorkspaceConversationSurface.tsx) coordinates the registered summary and shared dock. [WorkspaceSessionPane](../apps/web/src/app/workspace/WorkspaceSessionPane.tsx) retains channel and agent views. [ConversationSidebarTabs](../apps/web/src/app/workspace/ConversationSidebarTabs.tsx) groups tools into fixed categories and replaces a previously opened resource. Code needs several simultaneous resources of the same kind.

| Ownership | Implementation boundary |
| --- | --- |
| Code | Add a Code-specific shell beneath `apps/web/src/app/workspace/code/` and Code views under `apps/web/src/components/code/`. Own the Code toolbar, Task details, terminal drawer, tab strip, launcher, panel sizing, focus, close handling, resource restoration and Code shortcuts there. These are proposed directories. |
| Shared | Make one narrow selection at the workspace composition boundary, above Flow's summary registration and “one visible surface” effects. Route by the pane's resolved session or draft. Reuse the existing conversation renderer, session controller, stores, APIs and streams. Pass an explicit host for opening resources and answering requests. |
| Flow worktree | Leave `ConversationSidebarTabs`, the Flow presentation in `WorkspaceDockPanels`, `ChatSummaryPanel`, `BotDetails` and `components/secondary-sidebar/` available for the separate redesign. Do not move the Code tab strip into those components or make them interpret Code tab state. |
| Shared Project tools | Reuse [Project workspace operations](../apps/web/src/lib/projectWorkspace.ts) and extract reusable file, diff, Git, PR, action and terminal content from [the current Workspace section](../apps/web/src/components/agent/summary/ProjectWorkspaceSection.tsx) as needed. Keep existing Flow callers working through their current exports. Avoid a second copy of the data fetching or mutation logic. |

Agree on the narrow shared actions before parallel changes to the shell. They must support opening a Task in its canonical mode, revealing a scoped resource or location, attaching context to a specified draft, and responding to a specified request. Keep layout state private to each host. A Bot's Code link must bypass the temporary [Bot Task overlay](../apps/web/src/app/workspace/BotTaskMode.tsx) while ordinary Flow Tasks keep their existing behavior. Verify both worktrees independently and replay this seam after integration.

### Three controls, three different lifetimes

| Control | Expected interaction |
| --- | --- |
| **Task details** | Show the Computer, checkout, preferred editor, actions, repository selector, branch, Git actions and change summary. Add running servers, linked PRs/issues, automation, parent/children, side chats, context and usage when available. Keep row visibility and order configurable. Omit empty groups. Use an inline card at sufficient width and a popover when space is limited. |
| **Terminal drawer** | Toggle below the conversation independently. Support multiple terminals, split, rename, clear, find, select output and attach it to a draft. Share an existing terminal session when moving between drawer and panel. Hiding, resizing or switching mode must preserve running processes. |
| **Workspace panel** | Open the selected tab or a launcher. Resize, maximize and restore without losing chat scroll or draft. Preserve the previous details preference when the panel takes its space. At narrow widths use a sheet with Back and focus return. Keep the chat mounted and inert while covered. |

### Workspace interactions

1. **Open.** File links, search hits, PR links, change summaries, running servers and agent cards open at their exact destination. Selecting the same file at another line reveals the new location. Reuse singleton tools. Allow distinct files, PRs, issues, browsers, terminals and child conversations in parallel.
2. **Preview and keep.** A file picked for preview replaces only the clean preview tab. Double-click, explicit keep or editing makes a tab persistent. Mark dirty state, protect edits from preview replacement, and handle revision conflicts before saving. Keep file breadcrumbs, explorer selection, scroll, diff source and search position per target.
3. **Manage.** Support drag order, range selection, middle-click close, close selected/others/right/all, reopen eligible tabs and promotion of a side conversation into the main view. Return to the opener when possible, then a neighboring tab. Closing the last tab hides the workspace and restores the appropriate previous layout.
4. **Close safely.** Hiding the panel detaches the view only. Explicitly closing a live terminal or agent-controlled preview must describe the effect and confirm where required. Preflight every affected tab on bulk close. Keep running children and side chats with history. Discard an unused side-chat draft only if it has no accepted work or messages. Reopening an expired browser starts a fresh session. Never reconstruct an old command, write or approval by reopening a tab.
5. **Follow new work.** Provide T3-style optional automatic opening for a newly completed diff, newly linked PR or newly started subagent. A newer manual choice wins over a delayed event. Remember dismissal per event. Reconnect, history replay and routine refresh must not steal focus or resurrect a dismissed panel.
6. **Keyboard.** Scope keyboard handling to the focused window, pane, overlay and tool. Support `⌘K` commands, `⌘P` files, `⌘⇧F` project content, contextual `⌘F`, desktop `⌘W` and `⌘⇧T`, and forward/reverse F6 focus traversal. Respect IME, terminal input, browser shortcuts and modal capture. Escape unwinds one level, retaining the prior query and focus. Offer discoverable alternatives for reserved web shortcuts.
7. **Persist.** Build on [session tab buckets](../apps/web/src/app/workspace/store/workspaceState.ts) and [workspace persistence](../apps/web/src/app/workspace/store/workspaceStorePersistence.ts). Save versioned, safe UI descriptors scoped by account, team, Task and workspace binding. Keep window/pane presentation separate from resource identity. Revalidate on restore and drop invalid entries without affecting other tabs. Do not persist terminal contents, credentials, cookies or raw tool data in layout state.

### Launcher and destinations

The letter keys below apply **inside the open launcher**. Expose only capabilities available to the current user and host. When an action is discoverable but unavailable, explain the missing prerequisite. Avoid placeholder tabs.

| Destination | Interaction and binding | Delivery |
| --- | --- | --- |
| Files · F | Project root, tree, content search, line reveal, file preview/editor, revision-safe saves, attachments and quotes. Use the Task's actual checkout. | FC-04, FC-09 |
| Diff · D | Changes against selected base, Uncommitted, Latest turn, Turn, Commits. Preserve repository, file and hunk selection. | FC-04, FC-09 |
| Terminal · T | Existing or new host PTY, bounded replay, visible running state, input focus and explicit close. | FC-08 |
| Browser · B | Live project preview, dev-server navigation, profiles, viewports, annotations, recording, handover and floating preview. | FC-12 |
| Pull request · P | Open a particular PR, review revision and comment target. Support several PRs at once. | FC-10 |
| Linked items · L | Project PRs and issues linked to the Task, status, watch controls, link and unlink. | FC-10 |
| Subagents · A | Live tree with progress, parent relationship, attention state and permitted controls. | FC-11 |
| Side chat · S | Independent conversation and draft beside the parent. A side conversation uses the host panel for its links. Preserve the target's actual authorization and checkout. | FC-11 |
| Device · M | Device selection, live interaction, input ownership and disconnect. Distinguish a Computer desktop from a mobile simulator. | FC-12 |

For the exact interaction reference use [T3 Task details](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/ThreadDetailsPanel.tsx), [tab controls](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/RightPanelTabs.tsx), [panel state](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/rightPanelStore.ts), [close behavior](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/hooks/useRightPanelSurfaceClose.ts) and [automatic panels](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/hooks/useProactivePanels.ts).

## Shared behavior

The following contracts are proposed implementation details. Extend existing records, projections and routes where possible. Keep the names `Flow` and `Code` in the product. Use the existing Task session ID wherever T3 refers to a thread. A Project workspace identifies a checkout, while the right workspace panel describes a view onto it.

### Entry and routing

| User action | Required result |
| --- | --- |
| Switch to Code with no Projects | Offer open folder, clone repository and create/register Project on an eligible Computer. Let the user cancel back to Flow. Do not allocate a Task, Run or scratch directory. |
| Open a registered Project | Show its Tasks and New Task action. Make the effective Project, Computer and checkout visible before send. An explicitly registered non-Git folder may work as a Project with Git-only actions hidden. |
| Start from All projects, palette, shortcut, deep link, CLI or Bot | Require a resolved Project for a Code launch. If no selection exists, ask for it or return a recoverable selection requirement. Reject missing, scratch-only, path-only, archived, unauthorized or mismatched targets at Code admission. Preserve ordinary Flow sends. |
| Open a Project Task through search, Inbox, Board, history, notification, Bot card or URL | Resolve the current authorized session first. Open Code at that Task and the requested subview. Keep the referring Flow location for Back. Never promote a plain Flow Task simply because it mentions a Project. |
| View an older scratch, detached or inaccessible Task | Retain permitted history. Keep historical scratch outside new Code creation. Provide explicit registration, repair, reopen or authorized fork where supported. A failed lookup cannot switch to a different directory or create a replacement Task. |
| Change account, team, device grant or sharing | Invalidate stale previews, tabs, pickers, draft references, caches and shortcuts. Re-resolve permissions before the next action. A shared conversation can be readable while its Project, shell or files remain private. |

Use an explicit **launch intent** on new sends and an authoritative **Task classification** on server responses. Classify existing registered Project Tasks from their binding, including those still preparing. Keep channel, Bot and ordinary Task semantics intact. Return a minimal safe classification for a viewer who may open a Task without seeing private Project metadata. A client-supplied mode never grants capabilities.

Keep application mode separate from the numeric [sidebar page preference](../apps/web/src/components/sidebar/sidebarModeStore.ts). Remember the last visible mode by account and team, with separate last selections, draft identity, scroll anchors, expanded sections and focused controls. Resolve explicit navigation before restored state. In a split, the focused pane drives the sidebar and shortcuts. A background pane must never redirect the active one.

### Draft, launch and execution

| State | Durable meaning and failure handling |
| --- | --- |
| Draft | Key by account, team, surface and draft ID, then by Task after launch. Keep Project ID, Computer reference, workspace selection, repository/base refs, harness selection, supported model options, permission choice, text, references and attachment receipts together. No secrets or absolute path as authority. |
| Submit | Freeze the visible choices with stable Task, message and request identities. Recheck grants and versioned bindings server-side. Retry the same operation after a lost acknowledgement. Reject reuse with a different payload. Keep or restore the draft if admission fails. |
| Prepare | Bind the Task before queueing. Persist checkout creation, setup and failure state. Handle cancellation and retry with the initial prompt intact. An unknown host effect requires reconciliation. A failed worktree never falls back to root. |
| Execute | Use the existing claim, queue, stream and native attachment. The server controls admission, persistence, cancellation, recovery and scheduling. A harness controls its model/tool loop. Each adapter owns protocol, capability and native session binding. |
| Finish | Track response completion, waiting children, human input, PR watch, snapshot readiness and Task organization independently. Show a completed response while a diff is still capturing. Attach each Run to the checkout actually used. |

### Data and recovery contracts

Extend the existing records and events. The fields below describe the minimum information needed for reconciliation. Reuse equivalent keys already present. Resolve identity and grants from the authenticated request on every write.

| Owner | Proposed durable state | Retry and conflict rule |
| --- | --- | --- |
| Task and first send | Session, Project, workspace and Computer identifiers, binding revision, launch request, first message and preparation receipt | Same request and payload return the prior outcome. Reject a stale binding or conflicting payload before touching the host. |
| Queue | Task, control revision, stop intent, held Run, ordered message IDs, origin and acknowledged delivery | The [current queue](../apps/server/src/lib/agent/pending-queue.ts) combines Redis and process memory. Make accepted Code entries recoverable in the existing durable application store. Keep Redis coordination and preserve sender boundaries. Never acknowledge a memory-only fallback as durable. |
| Bot dispatch | Source session, message, acting Bot, action ID, destination Task, target message or assignment and last delivered event | Use a stable action ID per requested operation. Reconcile an interrupted send before repeating it. Permit deliberate repeated instructions with different IDs. |
| Decision | Original session, decision kind, request identity, state version, eligible actor, resolution and wake receipt | Resolve against the current open version. Retry a failed wake using its existing receipt. A stale surface refreshes the decision. |
| Review | Supervision request, criteria, target revision, last evaluated evidence, follow-up ID and outcome | An unchanged revision and evidence pair cannot generate a second revision request. A later human pause wins over a queued review. |
| Client | Versioned mode, pane, draft and tab descriptors with server references | Discard only invalid descriptors after a grant or binding change. Refetch authoritative state on an event gap before applying newer updates. |

### Bot, Task and Code integration

1. **Reference.** Extend editor chips, serialized drafts, attachments, message history and both channel and Task transports with typed references. Preserve existing teammate notifications and device mentions. Resolve Bot, Project, Flow Task and Code Task by stable ID. A Project reference does not invite a teammate, share a repository, change a model or run work.
2. **Resolve.** Separate questions about existing work from instructions to act. Honor an explicit Task first. For a Project plus “continue”, search accessible Tasks within that Project using existing relationships, titles, recent context, branches and linked items. Continue a clear match, ask a short disambiguating question for plausible alternatives, and offer a new Task when no continuation exists. For explicit new work, use the selected Project. Avoid silent creation on a failed lookup.
3. **Deliver.** Use the existing thread tools for a direct harness and the assignment path for a specialist Bot. Add explicit Project selection to direct creation from a Bot that has no checkout. Reuse the destination runtime and checkout when sending to an existing Task. Keep the actual parent and prior history. Default an ordinary Bot follow-up to queued delivery while busy. Use steering only for an intended immediate correction with confirmed support.
4. **Track.** Record a scoped relationship between the originating message, acting Bot, destination Task and accepted message or assignment. Preserve separate references for multiple Tasks and multiple requests to the same Task. Deduplicate each dispatch by origin and action identity. Return progress and results to the proper source even after reconnect. A follow-up to someone else's existing lineage must not reparent it.
5. **Supervise.** For a requested review, track criteria, last reviewed revision, outstanding work, feedback and outcome. Wake once per relevant change or report, compare the actual revision with the criteria, request a specific revision if needed, and stop on success, cancellation, lost access or a blocking decision. Reuse existing budgets and expose a no-progress state. A report or the Bot's own feedback must not cause an endless review loop.
6. **Answer once.** Render one pending request in Code, Inbox and the eligible originating Flow chat. Dispatch against its original session, request ID, kind and current version. Use the authoritative handler for questions, plans, permissions and secure input. First accepted resolution wins. Refresh every copy, reject stale answers and wake the requester once. Private approvals and secrets remain restricted to eligible people and the secure surface.
7. **Return.** Use a compact card with Task title, safe state, latest relevant result and contextual actions such as Answer, View changes and Open in Code. Recheck read, reply, workspace and approval rights separately. Only the selected Bot speaks in a group. Route a private question to the authorized person's Inbox if its original chat cannot safely display it.

### Controls that need distinct semantics

| Action | Contract |
| --- | --- |
| Steer / Queue | Use the selected preference, with a one-send override. Persist message ownership and stable ID. Show whether a message was accepted, queued, refused or still unconfirmed. An unknown steering outcome cannot also be sent as a second message. |
| Stop | Record stop intent and hold the affected Code queue before releasing the run claim. Block all drain paths, including reconnect, automatic retries and supervisor follow-ups. Distinguish requested, confirmed and unreachable. Cancel owned delegated work through existing controls. Keep independent linked work separate. |
| Resume | Release a confirmed hold once in queue order through explicit Resume or a deliberate new human send consistent with T3. A reconnect, webhook or Bot update cannot clear a user's hold. Reconcile uncertain delivery first. Keep native continuation separate from transport stream reattachment. |
| Snooze | Hide until the selected wake time without pausing execution. Wake on important input, failure or new activity. Keep Inbox attention authoritative. |
| Settle / Archive | Settle removes work from the active list and keeps it searchable. Reopen on new work. Archive removes it from active search and requires explicit restoration for Code delivery. Protect pending work and show affected watchers, schedules and trusted cleanup actions before transitions. Never use archive as a filesystem delete. |
| Edit / Fork / Rewind | Fork preserves the source. Conversation rewind keeps files unchanged. Coordinated rewind requires a recoverable isolated checkout, valid checkpoint and supported conversation transition. Never imply external changes were undone. |
| Change harness / move | Distinguish in-session model change, compatible native resume, portable handoff and rejection. Keep the selected billing connection explicit. A different Computer requires explicit authorized destination and checkout. Show what history, files and context travel. |

Stop on a Run does not cancel a Goal or Routine. A paused Code queue must not silently resume through automation. Show a blocked or deferred delivery on the relevant responsibility, with its own pause and cancellation controls.

## Delivery sequence

Each numbered item can be delivered in smaller changes. Its exit check describes what must be observable before dependent work relies on it. The order and proposed storage choices are engineering recommendations. Keep the first six items focused on a complete working journey.

| Milestone | Scope | Observable result |
| --- | --- | --- |
| A · One piece of work across modes | [FC-01](#fc-01--mode-switch-routing-and-existing-tasks) · [FC-02](#fc-02--project-selection-drafts-and-first-send) · [FC-03](#fc-03--live-turns-queue-stop-and-resume) · [FC-04](#fc-04--code-workspace-with-the-first-files-and-diff-journey) · [FC-05](#fc-05--one-mention-picker-and-reliable-bot-dispatch) · [FC-06](#fc-06--progress-decisions-and-supervision-in-both-directions) | Use Code directly or from a Bot. Follow up, answer, review and return without duplicate execution. |
| B · Daily development | [FC-07](#fc-07--daily-navigation-and-conversation-controls) · [FC-08](#fc-08--terminal-project-actions-and-running-servers) · [FC-09](#fc-09--files-diffs-git-and-history-recovery) · [FC-10](#fc-10--pull-requests-issues-and-watches) | Organize many Tasks, compose with context, keep a shell alive, review changes and work through a PR. |
| C · Parallel work and previews | [FC-11](#fc-11--side-chats-parallel-work-and-harness-transitions) · [FC-12](#fc-12--browser-annotations-and-device) | Compare isolated attempts, supervise children, inspect a running app and send precise feedback. |
| D · Product integration | [FC-13](#fc-13--preferences-automation-and-the-remaining-entry-points) and the [rollout checks](#verification-and-rollout) | Use the same controls from settings, notifications, automation and CLI. Verify recovery and safe degradation across supported hosts. |

**Dependency order.** Start FC-01 and the server work in FC-02 together. FC-03 and FC-04 can proceed independently after the first bound Task. Start reference discovery in FC-05 against the same binding. Combine reliable dispatch, the workspace and decisions in FC-06. For later milestones, run the terminal and preview feasibility checks during FC-04. FC-10 needs the repository and revision context from FC-09. FC-11 can start after milestone A. FC-12 needs host capability checks and server discovery from FC-08. Implement settings, permissions and accessibility alongside each owner, then reconcile them in FC-13.

### FC-01 — Mode switch, routing and existing Tasks

**Start here.** [Sidebar](../apps/web/src/components/sidebar/Sidebar.tsx), [workspace history](../apps/web/src/app/workspace/store/workspaceSurfaceHistory.ts), [session pane](../apps/web/src/app/workspace/WorkspaceSessionPane.tsx), [conversation view](../apps/server/src/routes/agent/conversation-view.ts).

- [ ] Return the safe Task classification in list, detail, search and live updates. Distinguish unresolved data from Flow. Use a single resolver for sidebar rows, palette commands, Back/Forward, links, tabs and split panes. Keep session URLs stable.
- [ ] Add the switch near the top of the existing sidebar. Preserve rail, collapse, Inbox and team footer behavior. Keep the old Project entry reachable until Code can resolve every authorized Project Task. Reuse the Project registry for filters, including empty Projects.
- [ ] In Code, start with a Project filter, New Task, Pinned, Active, Working, Snoozed and Settled. Offer Group by Project as an alternative. In Flow keep everyday navigation. Deduplicate rows by Task ID. Never count the same request twice in Inbox.
- [ ] Restore each mode's last valid selection on a manual switch. Give explicit targets priority on cold launch and wait for identity resolution before selecting a fallback. Reuse [retained views](../apps/web/src/app/workspace/retainedSessionViews.ts) with bounded eviction and a single subscription per session.

**Exit check.** Start in Flow with no Projects, switch to Code, return, then open an existing Project Task from search and go Back. Repeat with a running Task, two panes, a reload and a team change. Verify the correct draft, scroll anchor, sidebar selection, unread state and footer at every step.

### FC-02 — Project selection, drafts and first send

**Depends on** the classification contract in FC-01. Reuse [Project registry](../apps/web/src/lib/projectRegistry.ts), [Task selections](../apps/web/src/lib/taskProjects.ts), [drafts](../apps/web/src/components/agent/panel/composerDrafts.ts), [chat validation](../apps/server/src/routes/agent/chat-validate.ts), [Task binding](../apps/server/src/lib/agent/projects/task-binding.ts) and [preparation](../apps/server/src/lib/agent/projects/preparation.ts).

- [ ] Replace the single next-Task selection with isolated drafts. Support two unsent Tasks for the same Project with different branches, prompts and harnesses. Hold uploads against the correct draft through preparation and retries.
- [ ] Wire open folder, create, clone, register, repair, rename, icon, pin, archive and restore into the picker and Project menu. Show the Computer alongside duplicate names. Offer a visible default when opened from a Project. In All projects require a choice. Exclude the upstream scratch command and shortcut.
- [ ] Compose the first screen around prompt, Project, checkout, harness or Bot, model and permissions. Put optional base branch, existing worktree, effort and advanced options behind selectors. Resolve explicit choices first, then applicable Bot restrictions/defaults, Project overrides and eligible user defaults. Show conflicts before send.
- [ ] Enforce Code intent on server entry points for interactive, delegated, CLI and scheduled launches. Validate owner, membership, Project, Computer and checkout binding again when preparing and executing. Preserve non-project Flow behavior. Keep existing Tasks bound across model changes.
- [ ] Reuse durable launch and setup receipts, checkout coordination and trusted Project configuration. Show preparing, running, failed, cancelled and retry progress in place. Support starting in the background without moving focus. Preserve a prepared checkout on an ambiguous failure until reconciled.

**Exit check.** Try missing selection, same-named Projects on two Computers, an unregistered path, a non-Git folder, a missing branch and lost first-send acknowledgement. Repeat with two drafts and a background launch. One accepted request produces one Task, one initial message and the intended checkout, including after restart.

### FC-03 — Live turns, queue, Stop and Resume

**Depends on** FC-02. Trace [claim or enqueue](../apps/server/src/routes/agent/claim-or-enqueue.ts), [cancellation](../apps/server/src/routes/agent/run-cancel.ts), [thread stop](../apps/server/src/lib/agent/thread-stop.ts), [session release](../apps/server/src/lib/agent/session-released.ts), [pending queue](../apps/server/src/lib/agent/pending-queue.ts) and [steering](../apps/web/src/components/agent/panel/useSteering.ts).

- [ ] Add durable Code queue control keyed by Task, with a revision, hold reason, affected Run and ordered message identities. Verify durability in Redis-backed and local development configurations. Keep one authoritative queue and project its state through the existing stream and reload response.
- [ ] Serialize stop intent and hold with Run admission. Check the hold at claim, release, recovery, backstop, queue promotion and background dispatch. Cover an idle Task with queued work and a Run that finishes concurrently with Stop. Late events from an older Run cannot clear a newer hold.
- [ ] Review the stop path that discards agent-originated messages. Distinguish cancelled owned work from retained user follow-ups. Reflect cancellation or deferred delivery back to each origin. Avoid stranded Bot cards. Resolve unknown native delivery before retry or promotion.
- [ ] Extend the composer queue strip with pending, held and failed states, edit, remove, reorder, send now and Resume where supported. Match a send acknowledgement to the original draft. Show queued items while a snapshot or child is pending. Preserve the user's text on rejection.
- [ ] Keep the current conversation stream, user questions, approval cards, final messages and reconnect flow working in Code. Test unsupported steering, stopped while disconnected and a provider with an unresolved stop. Never claim native stop from a closed client stream.

**Exit check.** Queue two messages behind a running Task, Stop from a second client, disconnect, deliver a Bot follow-up and restart the server. No queued Run starts. Resume concurrently from two clients and confirm the surviving messages execute once in order. Repeat with a deliberate new human send.

### FC-04 — Code workspace with the first Files and Diff journey

**Depends on** FC-01 and FC-02. Start at the [composition boundary](../apps/web/src/app/workspace/WorkspaceConversationSurface.tsx), [workspace reducer](../apps/web/src/app/workspace/store/workspaceReducer.ts), [shortcut registration](../apps/web/src/app/workspace/useWorkspaceShortcuts.tsx) and [Project operations](../apps/web/src/lib/projectWorkspace.ts).

- [ ] Introduce the Code host described in [Code workspace](#code-workspace). Render header, details, resizable tabs, launcher and small-screen sheet. Keep the conversation independent of panel transitions. Limit shared workspace edits to routing, focus ownership and the host actions.
- [ ] Store ordered tab descriptors, active and preview IDs, opener, focus return and layout preference. Include relevant workspace, repository, revision and resource IDs in target identity. Use line/column as reveal intent. Prevent late results from painting a different Task after a switch.
- [ ] Connect a file link, file tree, project search, revision-safe text view, change summary and a per-Run diff to real Project data. Support attaching a selected range to the correct draft. Show capture in progress, empty changes, missing file, unavailable snapshot and permission loss separately.
- [ ] Expose only working launcher items. Add the shell's close, preview replacement, keep, tab order, keyboard traversal, restoration and manual focus rules now. Add each later resource's close semantics with its feature.
- [ ] Probe host support for PTY reattachment, browser embedding, port routing and desktop input. Record capability results in the relevant adapter. Define what can open externally and which controls require an integrated session before building FC-08 and FC-12.

**Exit check.** Find a symbol with `⌘⇧F`, open two locations and keep one, review a changed line next to the Task, maximize, switch modes, reload and reopen. Confirm the correct checkout, tab order and scroll position. Repeat on a narrow window and while a different pane has a Flow conversation open.

### FC-05 — One mention picker and reliable Bot dispatch

**Depends on** FC-02 for target identity and FC-03 for delivery. Start with [composer mentions](../apps/web/src/components/agent/panel/useComposerMentions.tsx), [serialization](../apps/web/src/components/agent/panel/composerSerialize.ts), [channel pane](../apps/web/src/components/channels/ChannelPane.tsx), [member mentions](../apps/server/src/lib/agent/mentions.ts), [thread tools](../apps/server/src/lib/claude-code-preview/preview-tools/threads.ts), [thread bridge](../apps/server/src/lib/agent/thread-bridge.ts) and [Bot assignment](../apps/server/src/lib/agent/project-assignment-task.ts).

- [ ] Share a resolver and chip representation across DM, group, Flow Task and Code composers. Query allowed targets with stable IDs, type, title and safe disambiguators. Rank current Project and recent relationships first. Group Bots, Projects and Tasks, distinguish Flow from Code, and retain existing people, device and file behavior.
- [ ] Support keyboard selection, paste of an internal link, deletion, editing, draft recovery and message history. Preserve display text independently of the reference. Resolve access on search, send, read and action. Fall back to a private or unavailable label when grants change. Never expand a mention into an entire transcript.
- [ ] Add scoped Project and Task lookup to the Bot's existing tools. Return enough evidence to distinguish status lookup, new work and continuation. Keep clarification in the source chat. Resolve an explicit Project to an authorized registered binding even when the originating Bot has no checkout.
- [ ] Extend [thread delegation](../apps/server/src/lib/agent/thread-delegation.ts) and assignment preparation for a selected Project. Preserve workspace inheritance rules for an already bound parent. Use the existing bridge for an existing Task, with stable message identity across retries. Recheck ownership, membership, destination state and grants before every action.
- [ ] Persist the source-to-destination relationship and operation result before acknowledging dispatch. Recover accepted-but-unreported sends through lookup. Track partial success per action when an instruction creates several Tasks. Keep independent work running when a sibling fails. Serialize conflicting checkout mutations or offer isolation.

**Exit check.** Exercise all of these from a Bot chat with real registered Projects. Verify the destination IDs and message counts after a simulated lost reply.

| User message | Expected result |
| --- | --- |
| “Bagaimana progres @Fix authentication?” | Read the accessible status. No new Run in the destination. |
| “@MagangHub lanjutkan autentikasi kemarin, perbaiki validasinya.” | Continue the one matching Task. With two likely matches, offer their titles and safe differences. |
| “Kirim ke @Fix authentication supaya refresh token juga dites.” | Deliver one follow-up to that Task, preserving its parent, checkout and history. |
| “Buat tiga Task di @MagangHub untuk tiga bug ini.” | Create three separately traceable Tasks with the selected Project. A retry of one failed creation leaves the other two intact. |
| “Mulai perbaikan di repo itu.” with no resolved Project | Ask the user to select a Project. No speculative Task or checkout. |

### FC-06 — Progress, decisions and supervision in both directions

**Depends on** FC-03 through FC-05. Start at [Bot work](../apps/web/src/components/channels/useBotWork.ts), [Bot questions](../apps/web/src/components/channels/BotChatQuestions.tsx), [decision cards](../apps/web/src/components/agent/panel/DecisionCardsProvider.tsx), [pending decisions](../apps/server/src/lib/agent/db/pending-decision.ts), [answer handling](../apps/server/src/lib/agent/decision-answer.ts) and [Task reports](../apps/server/src/lib/agent/task-reports.ts).

- [ ] Project the accepted relationship into a compact live card inside the originating conversation. Show queued, preparing, working, needs input, stopped, failed, ready for review and done with the relevant next action. Coalesce routine progress. Preserve meaningful replies and the final outcome in history.
- [ ] Retain the actual parent requirement for child reports. Deliver updates to an existing Task's separate authorized followers through the scoped link from FC-05. Deduplicate report and stream events by destination, origin and revision. Never broadcast a direct chat's progress to another audience.
- [ ] Route clarification, plan review, permission, rejection, cancellation and expiry through existing decision handlers. Reuse safe choices and free text. Keep secure input in its protected UI. Give Flow users a concise change summary and access to the relevant review without losing chat state. Open in Code reveals the exact Task and requested tab.
- [ ] Reconcile accepted answers in all open surfaces. Handle two clients, offline answers, a superseded request and an answer received while the Bot is inactive. Preserve only the authoritative response and resume once. Remove actions after a permission change.
- [ ] Extend [assignment recovery](../apps/server/src/lib/agent/project-delegation-recovery.ts) and existing monitoring for explicit supervision. Persist criteria, last processed report or revision, pending feedback and terminal outcome. Allow direct human intervention, pause, cancel and takeover. Stop repeated unchanged requests and surface missing evidence. A generic follow-up must not create a standing Goal.

**Milestone A exit check.** Start a direct Task, return to an unsent Bot draft, mention the Task, request a change and ask the Bot to review it. Answer from Flow while Code is open, observe one follow-up on a deficient revision, then verify completion. Open the exact diff and navigate Back. Repeat with an ambiguous target, revoked access, a group where only one member can read the repo, and a restart between acceptance and reporting.

### FC-07 — Daily navigation and conversation controls

**Depends on** milestone A. Build on [sidebar rows](../apps/web/src/components/sidebar/task-projects.ts), [Task organization](../apps/server/src/lib/agent/projects/task-organization.ts), [palette commands](../apps/web/src/components/session-search/paletteCommands.ts), [composer controls](../apps/web/src/components/agent/panel/composerControls.tsx), [model selection](../apps/web/src/components/agent/panel/ModelSelector.tsx) and [virtual rows](../apps/web/src/components/agent/panel/virtualRows.tsx).

**A. Sidebar and focus**

- [ ] Compute list placement from organization, live state and attention separately. Keep pinned rows pinned. Put eligible background work under Working, including waiting for children, watches and monitors. Return a Task to the top of Active when it finishes, fails or needs input. Keep the order of unrelated Tasks and the user's reading position.
- [ ] Support drag between sections, manual order, keyboard equivalents, context menus, multi-select and bulk actions. Add rename, regenerate title, copy link, unread, pin, settle, reopen, snooze presets/custom/indefinite, wake, archive and restore. Keep active search distinct from Archive. Offer five-second Undo for reversible triage and discarded drafts. Delay irreversible cleanup until undo has expired and preconditions still hold.
- [ ] Separate snoozing a running Task from checkout mutations currently guarded by idle checks. Persist organization and order with versions. Retry only reversible intent after reconnect, resolve stale conflicts and roll back rejected optimistic UI. Verify wake on human input and new activity. Keep the configured Working view and Project grouping consistent with filters.
- [ ] Add edge resize/hide/reveal, recent navigation, previous/next and attention shortcuts, keyboard row actions, drag a file onto a Task, drag a Task to a composer, global search and command palette. Show Project, branch, model, usage and PR status selectively. Avoid nested menus for frequent actions.

**B. Composer, transcript and harness**

- [ ] Extend the picker with `@` file/model context, `#` PRs, `$` skills and `/` commands. Distinguish an attached model reference from changing the selected model. Keep provider commands scoped to the selected session. Add reply quotes, rich paste, large text folding, previews, upload progress/retry, attachment limits, prompt history and stash with chips intact.
- [ ] Support configurable send, opposite-action and edit-last-queued shortcuts. With default macOS bindings, use `⌘Enter` for background start on a new draft, send and advance on an idle Task or the opposite follow-up while busy. Use `⌥↑` at the composer start to edit the latest queued message and preserve the current draft. Include Plan mode, plan revision and acceptance, supported reasoning and permission controls, context usage, rate-limit reset, manual compaction, new session and restart. Keep previous messages and diffs visible across a new session boundary. Show unsupported states honestly.
- [ ] Add per-device activity density, hide-success and Zen options that keep failures and requests visible, collapsible work, safe tool summaries, authorized command/output excerpts, edits and usage, plus low-distraction reading. Use explicitly displayable events only. Keep raw transport logs private. Support in-Task find, copy, quote, jump to the latest response, interrupt and retry with a clear scope.
- [ ] Restore drafts, selection, response anchors and scroll on warm switch or cold load. Keep the user's position while streaming, expanding activity, opening a panel or resizing the composer. Load long history incrementally. Offer suggestions, dictation and read-aloud only with available, authorized capabilities and accessible alternatives.

**Exit check.** Use keyboard alone to find a Task, queue and edit a correction, inspect work, jump to a hunk and return. Snooze during a Run, receive a question, settle, undo and archive it. Reorder on two clients, including one offline, and recover a long conversation without a jump or a duplicated message.

### FC-08 — Terminal, Project actions and running servers

**Depends on** FC-04. Follow [Project terminal](../apps/web/src/components/agent/summary/ProjectTerminalDialog.tsx), [tab teardown](../apps/web/src/lib/terminalTabTeardown.ts), [stream routes](../apps/server/src/routes/teams/runtime-streams.ts), [terminal transport](../apps/server/src/lib/claude-code-preview/runtime-terminal.ts) and [host PTY](../apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_terminal.rs).

- [ ] Decouple shell lifetime from the current transport loop, which kills the child on exit. Give the host a session identity bound to the authorized Computer and checkout. Support create, attach from sequence, resize, input, detach, exit and explicit terminate. Keep a bounded output buffer and signal replay gaps. Reauthorize each attach. Never resend uncertain input.
- [ ] Use one session and input owner across drawer and tab. Implement split, rename, clear, find, scrollback, copy, attach selection and shell choice. Keep focus and IME inside the terminal. Display detached, reconnecting, exited and expired sessions distinctly. A lost host process requires a new shell.
- [ ] Reuse [Project actions](../apps/server/src/lib/agent/projects/actions.ts) and [configuration trust](../apps/server/src/lib/agent/projects/project-config.ts). Show working directory, shortcut, start/stop, output and exit status. Invalidate trust when `.ngertiin/project.json` changes. Keep setup, explicit actions and settlement cleanup separate. Protect a checkout with a live detached terminal from retention.
- [ ] Associate discovered servers with process, Computer and Task. Open the correct port in Browser when supported. Add copy address, open in preferred editor and reveal folder on the correct machine. A remote path cannot be passed straight to a local editor.

**Exit check.** Run a harmless long-lived process in an isolated checkout, move between drawer and workspace, disconnect the client and reconnect. Confirm process identity, output order and cwd. Explicitly close it, verify exit and reject an unauthorized reattach. Change the config after trust and confirm the new command cannot run silently.

### FC-09 — Files, diffs, Git and history recovery

**Depends on** FC-03 and FC-04. Extend [files](../apps/server/src/lib/agent/projects/files.ts), [Run snapshots](../apps/server/src/lib/agent/projects/snapshots.ts), [Git operations](../apps/server/src/lib/agent/projects/git-mutations.ts), [forks](../apps/server/src/lib/agent/projects/forks.ts), [restores](../apps/server/src/lib/agent/projects/restores.ts) and [multi-repository operations](../apps/server/src/lib/agent/projects/multi-workspace.ts).

- [ ] Complete tree navigation, fuzzy file search and content search with result limits, cancellation and next/previous. Support file references, markdown, text, media, HTML and PDF previews with isolated rendering. Guard large or binary files, path traversal, symlink escape and stale saves. Keep unsaved edits recoverable when navigation fails.
- [ ] Implement all five diff selections in the launcher table, split/unified layout, wrap, whitespace, context expansion, file folding, search across files, next hunk and open at line. Anchor review comments to repository, source revision, path, side and range. Keep a draft review across switches. Flag outdated comments before attaching them to a prompt.
- [ ] Differentiate observed workspace changes from edits attributable to a Run. Use start/end snapshots and validated edit evidence. Handle commits during a Run, pull/merge noise, parallel edits, rename/delete, untracked files and partial capture. Label uncertain attribution explicitly.
- [ ] Complete repository selection, branch/base picker, status, history, stage/unstage, commit, fetch, pull, push, publish and conflict handling. Offer generation of commit text when supported. Revalidate branch, HEAD, index and working state immediately before each dependent operation. Preserve unrelated staged and untracked files. Refresh after native changes.
- [ ] Connect edit on an earlier user message to fork, conversation-only rewind and coordinated rewind. Preview affected turns, pending children, paths and checkpoint eligibility. Bound portable context for a fork and label native versus portable continuation. Disable unsupported destructive choices.
- [ ] For coordinated recovery, lock the idle isolated checkout, preflight every repository, persist a pre-restore snapshot and operation ID, apply verified changes and complete the conversation transition. On failure compensate only known effects, preserve the recovery point and block sending on unresolved divergence. Keep external PRs, messages and completed actions visible in history.

**Exit check.** Use a disposable Git fixture with two repositories, unrelated staged work and an agent commit. Compare each diff source, submit an inline comment, force a revision conflict and interrupt a restore between repositories. Verify recovery without a second prompt or lost files. Refuse restore on an active or shared checkout.

### FC-10 — Pull requests, issues and watches

**Depends on** FC-06 and FC-09. Extend [Project PRs](../apps/web/src/components/agent/summary/WorkspacePullRequests.tsx), [PR provider](../apps/server/src/lib/agent/projects/pull-provider.ts), [linked resources](../apps/server/src/lib/agent/session-thread-resources.ts), [webhooks](../apps/server/src/lib/agent/resource-webhook.ts) and [rechecks](../apps/server/src/lib/agent/resource-recheck.ts).

- [ ] Start with the existing GitHub Project integration. Inventory read, write, review, CI, issue and watch capabilities per connected account. Reuse eligible existing connectors and resource identities for other services. Never imply that a connected account has every permission.
- [ ] Link from a URL, picker, creation receipt or explicit agent action. Support several PRs, related issues and stack relationships per Task, manual unlink and an intentional dismissal that survives refresh. Open each at its real repository and revision. Allow starting work from an issue or PR after confirming the Project.
- [ ] Show files, comments, unresolved conversations, review state, failing checks, logs and retry when permitted. Support draft/create, review, reply, request changes, update, merge and close. Keep a private comment to the coding agent distinct from publishing it to the host. Verify target, head and authorization before each remote write.
- [ ] Reuse durable event subscriptions with a recheck fallback. Deduplicate webhook, poll and recovery observations by resource and effective revision. Define when to notify, wake a Task or resume an authorized Bot review. Stop on unlink, cancellation, lost grant or terminal state. Respect holds and optional settlement rules across stacked PRs.

**Exit check.** Replay duplicate and out-of-order events against an isolated repository. Advance the head during review, unlink while a poll is pending and revoke access. Verify one relevant notification and no stale write. Validate external creation, review or merge only in an authorized test destination.

### FC-11 — Side chats, parallel work and harness transitions

**Depends on** milestone A and FC-09 for checkout-changing operations. Start with [delegation workspace](../apps/server/src/lib/agent/projects/delegation-workspace.ts), [Bot assignments](../apps/server/src/lib/agent/bot-assignments.ts), [Task fork UI](../apps/web/src/components/agent/summary/ProjectForkDialog.tsx), [runtime moves](../apps/server/src/lib/agent/projects/runtime-move.ts) and [conversation moves](../apps/server/src/lib/claude-code-preview/conversation-runtime-move.ts).

- [ ] Show the parent, child tree, waiting reason, live progress and useful result. Distinguish native provider children, delegated Tasks and persistent Bot assignments. Expose native children read-only unless the adapter supports more. Route decisions to their authoritative owner. Avoid holding the parent's execution claim while waiting for a child that needs the same resources.
- [ ] Start a side chat from a selection or the current conversation, or open an existing authorized Task beside it. Keep its own draft, controls, permissions and history. Reveal resources in the host workspace, return to parent, promote to main, fork or send a selected result back explicitly. Keep its activity out of the parent transcript until shared.
- [ ] Support background send and next draft, send and advance, and multi-select models on a new Git Task. Show the count, selected connections, worktrees and potential cost. For explicit multi-model launch prepare one Task and isolated checkout per choice from the same base, with per-child receipts. Allow partial failure, retry one, compare results and apply a chosen change after review.
- [ ] Implement a capability matrix for model change, harness change, restart, resume, fork, Project move and Computer handoff. For an idle move within a Computer, keep the Task link and leave files in place. Verify a destination before rebinding. Never switch a busy Task's checkout. Keep a repair action when its directory disappears.

**Exit check.** Run two isolated attempts on the same prompt, fail one preparation, retry only that child and compare both results. Open a side chat while the parent streams, answer a child request, close and reopen the chat. Verify parent history, effective model, billing connection, unchanged root and handoff behavior after restart.

### FC-12 — Browser, annotations and Device

**Depends on** FC-04 and FC-08. Evaluate [BrowserView](../apps/web/src/views/BrowserView.tsx), [comments](../apps/web/src/views/browser/useBrowserComments.ts), [recording](../apps/web/src/views/browser/localPreviewRecorder.ts), [DesktopView](../apps/web/src/views/DesktopView.tsx), [Tauri host](../apps/desktop/src-tauri/src/) and [Computer architecture](vps-runtime-and-device-bridge.md).

- [ ] The current web/Tauri browser path falls back to an external browser. Prove one usable embedded page with input, resize, focus, disconnection and cleanup on the supported Tauri host. Compare an isolated native child view with a host-streamed session. Use the authorized Computer for remote servers. Keep external opening clearly labeled where integration is unavailable.
- [ ] Add per-Task browser tabs, back/forward, address, reload, find, history, zoom, appearance, viewport presets, rotation, profile choice and floating preview. Separate profiles by authorized domain. Keep untrusted content outside the application bridge. Route remote URLs through the corresponding authenticated host session. Never substitute the user's laptop for a remote loopback address.
- [ ] Support element picking, region annotation, screenshots and deliberate recording with visible start/stop. Attach a previewable artifact with its source and relevant position to the original draft. Protect credential entry and private data. Keep agent browser access configurable with explicit takeover, release, disconnect and reconnect behavior.
- [ ] Use Device for supported Computer interaction with visible host identity, connectivity and input ownership. Coordinate with the existing foreground input lease. Terminal processes can proceed independently. Keep unsupported simulator or physical-device targets absent until a real adapter is authorized.

**Exit check.** Open identically numbered ports on different Computers, verify the served content and annotate a local change. Hand control from agent to human and back, switch Tasks mid-recording and revoke the host grant. Confirm correct artifact ownership, stopped input and no leaked session. An external page alone cannot pass the integrated preview check.

### FC-13 — Preferences, automation and the remaining entry points

**Build alongside each feature and finish after milestones A–C.** Use [Settings](../apps/web/src/views/SettingsPage.tsx), [Goal scheduler](../apps/server/src/lib/agent/workspace-goal-scheduler.ts), [trigger executor](../apps/server/src/lib/agent/trigger-executor.ts), [watches](../apps/server/src/lib/agent/proactive-watches.ts) and [CLI](../apps/cli/src/agent.rs).

- [ ] Group appearance, keyboard, confirmations, notifications, title generation, text suggestions, prompt links, reading and voice preferences in existing Settings. Add discoverable command IDs, conflict detection, reset and platform-specific hints. Include model favorites, supported service tier and usage views. Distinguish actual usage, estimates and unknown cost.
- [ ] Show effective settings and their source at device, account, Computer, Project and Task scope. Support inherit/reset, trusted setup, cleanup previews, missing checkout repair, explicit default-branch refresh and retention exclusions. Never let a Project configuration override account policy or select a different billing connection.
- [ ] Integrate one-time, recurring, webhook and watch-driven work through current scheduling. Store selected Project, target Task or new-Task policy, acting identity and allowed checkout. Deduplicate scheduled occurrences, surface next run, missed or blocked work and cancellation. Recheck grants and limits at firing. Use Goals for durable responsibility and Routine for schedules or checks.
- [ ] Provide Jobs and automation entry points through existing surfaces, plus Inbox, PRs, Issues, Usage, notifications and deep links back to the original Task. Batch duplicate attention across windows. Avoid exposing code, question text or private titles in a notification without the appropriate visibility.
- [ ] Bring eligible skills, MCP tool discovery, connector status and interactive artifacts into the same composer and workspace. Separate inherited and app-owned skills. Enforce existing grants and isolate HTML previews. Expose supported list, open, send, status, stop and resume actions through existing CLI and authorized tool entry points with the same selection, idempotency and hold rules.
- [ ] Expose session health, permission loss, reconnect, update compatibility and safe diagnostics. Show user-facing recovery actions without leaking provider transcripts. Offer opt-in resume at a known usage reset only while the original connection is valid and no later Stop or cancellation exists.

**Exit check.** Schedule a Project action, change its grant before firing, recover access, and observe exactly one approved delivery for a valid occurrence. Open the notification in the correct mode. Repeat during a usage limit and a manually held queue. Confirm no alternate provider, surprise billing change or duplicate Task.

## Verification and rollout

### Checks to run during implementation

Use a disposable local Git fixture with two repositories, a registered non-Git folder and an authorized test Computer. Add a second Computer or client for routing and race cases. Reuse scoped Project probes after checking their current prerequisites. Never run a publishing or billing probe against an arbitrary account.

| Area | Probe or journey | Required observation |
| --- | --- | --- |
| A · First run | Web and Tauri, empty account, restored account, keyboard and pointer. Start from the sidebar, picker, URL and CLI. | Flow first, remembered mode next, Project selection mandatory for Code, existing Tasks accessible. |
| A · Shared work | Real Bot DM and group, two signed-in clients, one Project, two similar Tasks. Use the FC-05 messages, then answer one request from both clients. | Correct destination, one accepted reply, safe audience, no duplicate delivery or forced mode change. |
| A · Reliability | Delay bind acknowledgement, drop a stream, Stop during completion, restart and replay. Inspect Task, Run, queue and host receipts. | One admitted action. A held queue survives restart. Unknown effects enter reconciliation. |
| B · Navigation | Use `⌘K` and `⌘⇧F` to find `splitProjectRows` or a fixture symbol. Reveal file, keep tab, inspect diff, close and return. Try F6, Escape, IME and custom bindings. | Focus, draft, selected line and chat position survive. No shortcut leaks into terminal, dialog or other pane. |
| B · Development | Modify files, stage unrelated work, run a dev server, commit, review, rewind in isolation and recover an interrupted operation. | Actual host state agrees with the UI. No lost index changes, duplicate shell or false restore. |
| B · Remote review | Use a scoped test repository or replay connector events for review, CI failure, retry, new head and unlink. | No stale review, duplicate wake or publish without authority. Separate replay evidence from real host writes. |
| C · Parallel work | Run two different models where authorized. Compare child checkout, native identity, parent reporting, approval and recovery after host loss. | No shared edits mistaken for isolated changes. Each billing connection remains the one selected. |
| C · Preview | Open a development server, record, attach, take over, disconnect and try an invalid destination. | Correct host and draft, one foreground owner, explicit unavailable state and no unapproved input. |
| D · Continuity | Exercise existing Flow chats, ordinary Tasks, Inbox, Board, Goals, Routine and team switching before and after merging the separate panel redesign. | Existing history and permissions survive. Bot links and Code workspace behavior still work independently. |

**Evidence by layer**

- UI changes require direct computer use against the real API in the running web app and Tauri on macOS ARM64. Check Paper and Ink, narrow and wide windows, collapsed sidebar, keyboard-only use and visible focus. Compare with the reference flow, including intermediate and error states.
- For API, host and recovery work, inspect persisted outcomes and actual process or repository state. Reuse [Project launch](../scripts/project-workspace-e2e.mjs), [delegation](../scripts/project-workspace-delegation-e2e.ts), [sync](../scripts/project-workspace-sync-ui-e2e.mjs), [terminal](../scripts/project-workspace-terminal-e2e.ts), [restore](../scripts/project-workspace-restore-ui-e2e.mjs) and [runtime move](../scripts/project-workspace-runtime-move-ui-e2e.mjs) probes where they exercise the changed path. Add focused checks for new races or data-loss risks.
- Verify Codex/ChatGPT, Claude, OpenCode and Pi through their ACP adapters and Muse Code through SDK/MSP, recording the actual capabilities exercised. A successful portable fork proves only portable continuation. Preserve the accepted Muse API-key scope. Muse subscription requires its own verification.
- Profile a cold launch and repeated warm switches using a long transcript, many Tasks, live output and several tabs. Compare interaction latency, retained views, memory, stream count and rehydration requests with the pre-change baseline. Investigate duplicate streams, unbounded retained output and lost scroll anchors before rollout.

### Release order and rollback

1. Ship additive server projections, durable holds, versioned actions and host capability discovery before depending on them in clients. Preserve existing IDs and history. Reconcile historical bindings lazily from verified data. No destructive migration is planned.
2. Enable the milestone A journey together once the new route can reach every previously accessible Project Task. Expose the switch to all users. Until each existing Project tool has a Code equivalent, keep it reachable through a temporary entry in Code using the existing view or dialog. Remove that entry only after its replacement passes the same journey. Keep legacy links as redirects.
3. Advertise server, client and host compatibility explicitly. Reject unsupported mutations with a recovery action. An older client cannot bypass selection, clear a hold accidentally, resume an archived Task or write to a stale checkout.
4. If the new shell needs rollback, keep the server-side safety checks, operation receipts and queue holds. Return to compatible navigation with a path to recover pending work. Do not deploy an older queue worker that ignores holds. Preserve unsent drafts and live host sessions unless explicitly ended.
5. Verify the independent Flow panel worktree against the shared routing and resource actions after integration. Keep the Code workspace releasable even if the Flow redesign has not started.


## Coverage and sources

The earlier [Project workspace plan](project-workspace.md) records the existing registry, workspace, review and recovery foundation. Its prior acceptance applies to that scope. This plan changes how those features are reached and coordinated. Keep the [Computer and device boundary](vps-runtime-and-device-bridge.md) intact. A worktree separates checkouts. User and organization privacy requires separate authorized execution domains.

The interaction walkthrough used **T3 Code Beta 0.1.13** on desktop, including the command palette, project search, file reveal and return to details. The implementation reference is [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/releases/tag/v0.1.16) at [64fe9a63](https://github.com/pingdotgg/t3code/tree/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff). Source findings and optional features may differ from the observed desktop build. Keep provenance, license and notices for adopted code or dependencies.

| Delivery | T3 reference | Ngertiin gap or adaptation |
| --- | --- | --- |
| FC-01, FC-07 | [Sidebar](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/Sidebar.tsx), [attention and grouping](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/thread-sidebar.md), [offline operations](https://github.com/pingdotgg/t3code/blob/v0.1.16/packages/client-runtime/src/state/threadTriageOutbox.ts) | Reuse session rows. Derive status placement separately from the current Project tree and support running snooze independently of checkout mutation. |
| FC-02 | [Launch](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ThreadLaunchService.ts), [Project settings](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/project-settings.md), [drafts](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/composerDraftStore.ts) | Projects, checkout selection and preparation exist. Bind them to each draft and close unbound Code entry paths. |
| FC-03 | [Turn control](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ProviderTurnControlService.ts), [runtime recovery](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts) | Existing release can start queued work. A durable user hold must govern every new claim. |
| FC-04 | [Panel surfaces](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/RightPanelSurfaceContent.tsx), [launcher shortcuts](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/shortcuts/rightPanelShortcuts.ts), [focus](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/keyboard-focus.md) | Keep several tools and resource instances open. Replace the one-resource assumption only inside Code. |
| FC-05, FC-06 | [Composer](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/composer.md), [send flow](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/useComposerSend.ts), [delegation](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/subagents.md) | Typed references must survive the Bot transport. Reporting to the origin of a follow-up needs a relationship independent of parentage. |
| FC-07 | [Timeline](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/ThreadTimeline.tsx), [keybindings](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/keybindings.md), [settlement](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ThreadSettlementService.ts) | Preserve Ngertiin's transcript visibility and responsibility rules while adding command, review and attention behavior. |
| FC-08 | [Drawer](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/ChatTerminalDrawers.tsx), [terminal manager](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/terminal/Manager.ts), [scrollback](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/terminal.md) | Host shell ownership must survive a transport disconnect. |
| FC-09 | [Diff](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/diffs.md), [edit and rewind](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/web/src/components/chat/useTimelineRewind.ts), [restore checks](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/CheckpointRestoreSafety.ts) | Use existing snapshots and fork support. Make native conversation rewind conditional on provider and checkout safety. |
| FC-10 | [Source control](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/source-control.md), [PR watch](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/PullRequestWatchReactor.ts) | Connect Project PRs to existing resource watches and keep review targets revision-aware. |
| FC-11 | [Fork](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ThreadForkService.ts), [session transitions](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/orchestration-v2/ProviderSessionTransitionPolicy.ts), [handoff](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/peer/handoff/ThreadHandoff.ts) | Retain distinct native children, delegated Tasks and Bot assignments. Use authorized Computers for transfers. |
| FC-12 | [Browser](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/browser.md), [control transfer](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/preview/SessionControl.ts) | Prove embedded local and remote interaction on supported clients before exposing control or recording. |
| FC-13 | [Scheduled work](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/scheduledTasks/ScheduledTaskService.ts), [workflows](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/workflows.md) | Use current triggers, Goals, Routine and recovery. A standalone workflow engine requires a separate scope decision. |

### Product boundaries

- **Code experience.** Use the T3 interactions above, including the right workspace, with Ngertiin visual components, Hugeicons, shared [design tokens](../packages/design-tokens/) and [motion variables](../apps/web/src/styles/transitions-root.css). Keep [index.css](../apps/web/src/index.css) as an import list. Keep styling and layout ownership local to each feature.
- **Shared Ngertiin behavior.** Identity, organization, billing, persistence, authorization, admission, event delivery, cancellation and recovery remain authoritative in Ngertiin. Implement through existing services. Keep Flow's Bot and Task panel redesign outside this plan.
- **Intentional differences.** No new scratch Code work, automatic Project choice from prose, implicit switch of billing source or new task orchestration engine. Retain ordinary Flow Tasks, scoped Bot identity and direct harness use.
- **Separate scope decisions.** Track optional cross-Project Task groups, independent desktop windows, public guest links, arbitrary linked environments, a standalone workflow builder, additional SCM hosts, outside-agent servers, OS-level browser session import, mobile simulator and physical-device bridges, new harnesses and new distribution platforms separately. Project grouping, the Working section, side chats, supported Computers, existing authorized tools and webhook schedules are already in the delivery items above. Revisit optional features with a concrete user journey and a supported host before claiming parity.
