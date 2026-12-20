# Choosing AI and computers in Ngertiin

**Product and implementation proposal · 20 December 2026 · Planning only**

**Outcome.** A member can answer three questions before sending work. Which AI account will run this? Who pays for it? Where will my files and tools be available? In the common case they just type and send. Connecting Codex after Claude Code should add an account on the same private computer. Returning tomorrow should reopen the same Bot with the same account and files.

**First release.** Fix the choice shown on the existing deployment. Keep the organization service, personal computers, installed agents, account sessions and data intact. Make the current demo useful without reinstalling or asking anyone to sign in again. Treat reducing the number of containers as a separate operator decision.

| Read first | Decision |
| --- | --- |
| [Walkthrough](#walkthrough) | What a first-time or returning user sees |
| [Findings](#findings) | How beta.3 can give different answers to the same user |
| [Placement](#placement) | Where organization keys, personal accounts and files may go |
| [Selection and recovery](#selection-and-recovery) | What happens on change, failure and retry |
| [Delivery](#delivery) and [acceptance](#acceptance) | What to build first and how to disprove the design |

## Walkthrough

### The demo after the change

A returning owner opens their Claude Code Bot. The composer shows **Claude Code · My account**. The detail view gives the model, the saved account label and **My cloud computer**. No setup screen, new computer, account probe that sends a prompt, or automatic introduction. The existing Pi service without an organization key is absent from runnable options. In organization settings it reads **Online · No AI provider configured** with **Add provider** for an authorized admin.

The owner chooses **Connect another account → Codex**. Ngertiin finds the existing private computer, offers **Sign in on My cloud computer**, and returns to the same draft after the provider flow. Claude Code still works. Choosing **Use Codex for this chat** applies only to this new draft. For an existing Bot, show the change preview below first. Cancelling sign-in leaves the old selection and draft untouched.

If an admin later grants an organization connection called *Research*, an eligible new chat shows **Research · Organization API** once. A personal Claude Code Bot keeps its account. The key does not become a Claude Code login. An API-backed option can disclose **Runs with Pi** and its tool limitations in details. If placement is unsafe or the model is unavailable, offer the appropriate repair instead of claiming readiness.

### A new user with no account on this deployment

Show a single **How would you like to start?** sheet inside the draft. List only permitted actions. Give a usable organization connection its own named row when available. Without a connection on a fresh personal install, the main action is **Connect my account**. Keep **Set up later** visible. Put **Set up AI for my team** under the administrator's additional options.

| User action | Next screen | What must survive Back or refresh |
| --- | --- | --- |
| Connect my account → Claude Code | If a compatible private computer exists, show its name and **Sign in**. Otherwise offer **Use this Mac** where supported, **Link a computer** or **Create my cloud computer**. | Draft and chosen account type. No resource is allocated by choosing Claude Code. |
| Create my cloud computer | “This workspace will host a private computer for your files and sign-ins. You can add Codex here later.” Show the actual owner, resource policy and applicable cost. | One provisioning request. Reopening shows progress on the same computer. |
| Computer connects | Continue directly to Claude Code sign-in. If the user left, offer **Continue setup** on that same computer. | The computer and unfinished sign-in stay discoverable. An expired vendor challenge gets a fresh attempt. |
| Sign-in succeeds | Show the account, default model if permitted and **Use for this Bot**. Return to the original draft. | The user can finish without creating another Bot, retyping a prompt or visiting Settings. |
| Send | Start exactly one turn. On success show the result in the original conversation. | A reload attaches to the existing run, including any pending approval. |

For the organization path, choosing the granted source goes directly to model selection or the draft when the execution location is unambiguous and permitted. If a private computer is needed solely for isolation, explain that once. The user already has model access and should never be asked to obtain their own API key to finish this path.

### First visit, invitation and return

1. Authenticate and resolve the workspace, membership, permissions and any existing Bot, project or conversation. Enter the workspace immediately. Reading, inspecting history, editing a draft and managing settings remain available without an AI account.
2. Load the relevant account, computer and model state together. Retain the current selection while checking. A timeout shows **Couldn’t check AI access · Retry**. It must never look like a fresh install.
3. Resolve the action below. Create a first Bot profile independently of whether it can run. If the user chose to set up later, keep the profile and an unsent draft. Do not send a greeting or consume quota.
4. Show the selected source in the composer. A deliberate **Start chat** or **Send** authorizes one action. If there is already a message, use that message as the first turn. Suppress a competing introduction. Show **Ready to try** before the first successful response and a specific repair on failure.

| Situation after checking | What the user sees | Action and result |
| --- | --- | --- |
| Existing conversation or Bot | Its exact account and computer, including any problem | Resume on that selection or repair it. Never replace it from recent choices. |
| One eligible connection, including a granted organization key | One suggested choice next to the draft, with payer visible | Start without pairing a Mac or adding an account. No prompt on page load. |
| Multiple eligible connections | Compact chooser grouped by **Mine** and **Organization** | Restore an explicit, still-valid preference for this context. With different payers and no preference, ask once before sending. |
| No connection, existing computer | **Connect an AI account** on that computer | Sign in, resume unfinished setup or wake it. Only offer a new computer as an explicit alternative. |
| No connection, no computer | **Connect my account**, **Use my computer**, **Set up later** where available | Pick the account first. If hosting is needed, disclose the destination, persistence and applicable compute cost before creating anything. |
| Owner setting up team AI | **Add organization provider** | Save the key securely, select models and access, confirm the execution location, then offer an explicit, potentially billable test. Start with restricted grants. |
| Invited member without access | **Use my account** if policy allows, otherwise **Ask an admin** and **Set up later** | Explain what is needed without listing restricted connections. No invitation loop or automatic message to an admin. |
| Managed device, project, or team policy forbids all available choices | Reason scoped to that task and a permitted next step | Preserve browsing and the draft. Do not suggest creating a computer that cannot open the project. |

On an existing workspace sign-in, never rerun the new-workspace wizard just because a device is asleep, a catalog request is pending, or the first Bot is incomplete. A user may skip the wizard and finish from the same chat. After a team switch or OAuth return, verify the original user, team and draft still match before returning there.

### What belongs on each screen

| Surface | Default | Only when needed |
| --- | --- | --- |
| Composer and first Bot | Account or connection name, source, model when chosen | Computer when location matters, two accounts look alike, or a repair is required. Details show billing, available tools and harness. |
| New account | Select Claude Code, Codex or another supported option | Pick an existing eligible machine. Show installation, sign-in or a new private computer only when required. |
| Settings → Computers | One row per real computer with its accounts, owner, sharing scope and state | Add account, sign in again, wake, manage access, update, inspect storage or remove. Keep incomplete setup recoverable. |
| Organization → AI providers | Authorized connections, models, grants and limits | Key rotation, last verification, usage, affected Bots and Routines, organization execution service health. Never show key material. |
| Bot or Task details | Current source, computer and files | Preview a change, show who may make it, and identify dependent work. Keep read-only history available. |
| Operator diagnostics | Service health and release version | Runtime IDs, adapter versions, capacity and technical reasons. Keep these out of the normal account list. |

Use **On this Mac**, **My cloud computer**, **Team computer** and **Shared with me** according to verified ownership. Make “cloud” describe where work runs. Avoid implying that hosting includes AI credits. In a compact picker the name and source stay visible without relying on color or hover. Keep secondary detail keyboard and touch accessible. Preserve focus, scroll and typed text during polling and sign-in. Test narrow web, desktop, Paper and Ink.

## Findings

Reviewed the deployed [beta.3 revision](https://github.com/manikandareas/ngerti.in/tree/022462fd27e470ae8b4123c56b494231cfa5fef3) and the local planning branch at `7a4a2464`. The linked onboarding, selection and dispatch paths were compared with the release. Local Marketplace and channel work is outside this plan.

Read-only demo observation on 20 December 2026 found one organization Pi registration, zero saved provider connections, one Docker computer reporting Claude Code and OpenCode, and no team fallback rules. The deployment had one workspace and one user. An agent reporting signed in does not prove a paid subscription. The observation does not establish which picker the user saw, whether a particular model will answer, or multi-user isolation. No user session, chat content or secret is required for this diagnosis.

| Finding and source | Consequence |
| --- | --- |
| [Installer](../deploy/production/init-env.sh) enables both paths for `single_org`. [Compose](../deploy/production/docker-compose.yml) starts one shared Pi command with login disabled. [Binding](../apps/server/src/lib/instance/org-runtime.ts) registers it at startup. | An empty service exists before the first personal sign-in. Deleting its registry row is not a durable way to turn off a configured service. One organization can have many users. |
| [Join check](../apps/web/src/views/onboarding/setup/orgOnboardingReady.ts) accepts any active external runtime without `notReady`. [First chat](../apps/web/src/views/onboarding/setup/useFirstChatRuntimes.ts) passes an empty key list and selects online, signed-in, personal local entries. [Computer step](../apps/web/src/views/onboarding/setup/ComputerStep.tsx) infers computer connectivity from that list. | Joining can skip setup when no AI is usable. Creating a workspace can request a computer even where an authorized key or a signed-out computer exists. Checking only for Pi would still miss grants, models and placement. |
| [Settings](../apps/web/src/views/settings/agentPresentation.ts) includes external instances. [New chat](../apps/web/src/lib/providerPresentation.ts) replaces external Pi with a row for each ready compatible key on each Pi. [Open chat](../apps/web/src/components/agent/panel/conversationRuntimeControl.ts) starts with raw instances and decorates the bound one. | Inventory and choices have different counts. A key can appear multiple times, and the raw service can appear on a different surface. A synthetic picker ID is not a server runtime ID. |
| [Workspace onboarding](../apps/web/src/app/workspace/WorkspaceOnboarding.tsx) passes an empty connection argument to the first introduction. [Chief introduction](../apps/web/src/components/channels/ChiefIntroduction.tsx) already passes both IDs. [Server](../apps/server/src/routes/agent/routes-proactive.ts) accepts both and validates the selection. | Simply loosening the first picker filter would lose the key or send the wrong identifier. Carry the full selection through model lookup, creation, retry and resume. |
| [Access checks](../apps/server/src/lib/agent/providers/access.ts) distinguish managing from using. [Provider views](../apps/server/src/lib/agent/providers/types.ts) carry `canManage`. [Turn dispatch](../apps/server/src/lib/agent/providers/turn-dispatch.ts) also rejects custom providers lacking models. | A visible, ready-looking provider can still be unusable. Resolve use rights and available models before offering it. |
| [Local catalog](../apps/server/src/lib/claude-code-preview/local-runtime-list.ts) describes a Docker computer as `kind=local` with a VPS reference. Its `shared` flag covers non-Box devices. [Device access](../apps/server/src/lib/agent/devices/box-access.ts) handles separate grants. | Inferring privacy from `local`, a VPS label or the absence of `shared` is unreliable. Check actual ownership, managers, grants and the execution boundary. |
| [Add account](../apps/web/src/views/settings/BoxAgentSetup.tsx) already supports agents on a computer. [Add dialog](../apps/web/src/views/settings/AddAgentDialog.tsx) has a login close path calling `added`. [Device creation](../apps/server/src/routes/agent/routes-devices-box.ts) has duplicate checks including an in-process guard. | Reuse the host. Distinguish vendor success, cancel and pending registration. A second tab or worker must recover the existing provision request. |
| [Recent choice](../apps/web/src/components/agent/panel/newChatChoice.ts) is keyed by team, [ranking](../apps/web/src/lib/agentName.ts) prefers a VPS when the last choice disappears, and [new chat](../apps/web/src/components/agent/panel/useNewConversationRuntime.ts) loads provider data separately. | An empty or late response can change the suggestion. Scope preferences by actor and distinguish suggestion from selection. A changed suggestion alone is not evidence of a misbilled turn. |
| [Fallback](../apps/server/src/lib/claude-code-preview/runtime-fallback.ts) skips direct key bindings and projects. [Credential inheritance](../apps/server/src/lib/agent/db/credential-source.ts) also resolves a parent Bot’s key. [Move checks](../apps/server/src/lib/claude-code-preview/runtime-move-target.ts) include project-specific checks. | Audit inherited bindings, non-project moves and retries with the effective source. Preserve explicit safe recovery rules. No billing crossover was reproduced on the demo. |

### Reproduction without touching an account

Six synthetic catalogs exercised the existing join check, Settings visibility, key expansion and new-chat selection functions. The table shows their current output before any proposed safety checks. A key in these fixtures is metadata only.

| Catalog | Join skips computer step | Settings agent count | Usable new-chat choices |
| --- | --- | --- | --- |
| Active organization Pi alone | Yes | 1 | None |
| Pi and one ready team key | Yes | 1 | Team key |
| Previous row plus signed-in personal Claude Code | Yes | 2 | Both, team key suggested first without a saved choice |
| Team Pi and signed-out personal Pi with the same team key | Yes | 1 | Two entries for one key |
| Team Pi and a ready custom key with no models | Yes | 1 | One, although dispatch rejects it |
| Team Pi without a key plus signed-in personal Claude Code | Yes | 2 | Claude Code only |

Existing focused tests passed locally, 39 web tests in seven files and 34 server tests across provider dispatch, Docker computers and fallback. They document current behavior. The matrix is a function-level observation, not a replay of the user's login or evidence of paid model execution.

## Placement

Reuse the [VPS plan](vps-runtime-and-device-bridge.md) for the distinction between team work and a member's computer. Follow the [Cloud proposal](ngertiin-cloud.md) for future hosted costs. This proposal changes presentation, first-run discovery and the rules for selecting an eligible location. It does not activate managed AI, introduce hosted billing or approve new harnesses.

### One computer can host several accounts

A **computer** provides files, processes and tools. A **harness** runs the agent loop. An **account or connection** identifies the authorization and AI billing source. A **model** is a compatible choice within that source. A **Bot** retains its identity and work across changes. Keep those concepts distinct even when one row represents the complete choice.

| Source | Where to run | What to show and enforce |
| --- | --- | --- |
| Personal Claude Code or Codex sign-in | Owner's eligible private cloud computer or full local runtime | Use the vendor's login on that host. Display the actual account or a safe alias. Keep separate account instances distinct, including two logins to the same vendor. |
| Other supported personal agents, including local Pi and OpenCode | A computer advertising that capability and a compatible adapter | Use reported authentication mode. Distinguish free models, CLI API credentials, custom endpoints and provider sign-in. Never infer a paid plan from installation, `signedIn` or a provider name. |
| OpenAI, Anthropic or OpenAI-compatible saved API connection | Pi on an authorized, compatible execution domain with a working proxy route | Show the connection label and source. Confirm model access, tools and scope. A missing custom model list is an admin repair. No vendor sign-in required for this key. |
| Muse Code saved API connection | Supported Muse Code agent on an eligible computer | Use its own SDK/MSP path and key. Keep unavailable on generic Pi. Subscription behavior remains unverified. |
| Externally registered team runtime | Only the capabilities and sign-ins explicitly supported on that host | Treat identity, access and health independently from the Compose Pi service. Do not repurpose admin login as personal login. |
| Desktop in client-only or Device Bridge mode | Existing authorized execution host | Allow approved local file assistance where supported. A bridge alone cannot run an agent or become a shared computer. |

**Billing boundaries.** The API mapping covers saved [provider connections](../apps/server/src/lib/agent/providers/turn-dispatch.ts). A vendor CLI may separately [accept a key](../apps/web/src/views/settings/apiKeyProviders.ts) or support its own login. Do not relabel those as organization grants or as subscriptions. Provider sign-in stays on the computer. For a saved key, retain the [per-run proxy](../apps/server/src/routes/internal-llm-proxy.ts) and [Pi session isolation](../apps/runtime/image/pi-session.mjs). Keep the personal auth file out of proxied sessions. Do not pass a raw organization key to the client, operator UI, remote process or another member. Unknown billing or account drift requires repair before running a cost-sensitive binding.

### Deployment choices

| Situation | Recommended behavior |
| --- | --- |
| Existing demo or upgraded installation | Leave both services and their data intact. Reuse the current private computer. Hide the unconfigured Pi service in task choices and explain it in admin settings. |
| Fresh owner-operated install using personal accounts | Offer **Personal accounts only** as an explicit setup choice. Start with an existing full local computer or create one private cloud computer when requested. The shared Pi service can remain off. |
| Organization using API keys | Enable organization execution for authorized team workloads. Provide separate execution for private work. Granting model access must not grant shell, desktop or workspace access. |
| Mixed organization | One member-owned computer can carry several compatible logins. Keep team execution separate. For a member without a private computer, present the allowed hosting options before allocating one. |
| Operator disables hosting, or uses a separately registered runtime | Honor each capability independently. Show local, existing remote or team options only when authorized. Do not promise a cloud computer, or require Docker for desktop-only use. |
| Later hosted product | Treat managed model allowance and paid compute as separate policy inputs. An existing customer key does not imply free hosting. Keep hosted choices absent in self-hosted mode unless explicitly enabled. |

`single_org` describes tenant count. It does not prove a single human, and the next invitation must never expose the original owner's sign-ins. Even a single member cannot safely convert a shared organization runtime to a personal login host by changing the agent command. A future personal-only installer profile changes enabled services, not membership semantics. Enabling team AI later must leave personal volumes and sessions untouched.

**Privacy rule.** Shared organization compute is for explicitly shared work. A private Bot DM, its private attachments and personal sign-ins require a private execution domain. A separate path under an otherwise shared OS account is insufficient. Organization API access can fund private work when Pi runs in an approved, isolated member environment. Validate proxy reachability, scoped token handling, model enforcement, grant revocation and file isolation before enabling a new placement. The current UI expands a key on each Pi. That is insufficient evidence that every destination is authorized or working. Do not enable unqualified combinations. If an organization key is the only option for a private request and isolation is missing, offer **Set up a private computer** or **Ask an admin**. Keep the request private and unsent.

The self-hosted operator has infrastructure access. Describe privacy relative to other workspace members, with separate operator disclosures. Before changing an existing personal computer to shared use or giving someone management access, check for personal credentials, browser state, active work and retained files. Block unsafe sharing. Offer a clean team-owned environment without copying the private home. Keep previously shared devices visible for authorized review and remediation.

## Selection and recovery

### A common decision across surfaces

Extend the existing runtime catalog and access checks with one server-side decision used by onboarding, first Bot, new chat, current chat, Bot settings, project tasks, scheduled work and move previews. Keep computer and provider management inventories separate. One rule set can return different answers for private chat, a shared Task and a checkout-bound project.

1. **Establish context.** Derive the authenticated actor, workspace, Bot owner, effective parent, task, project, requested capabilities, execution scope and any existing selection server-side. Do not trust caller-provided ownership, visibility, spend authority or device type.
2. **Inspect computers and accounts.** Use [device grants](../apps/server/src/lib/agent/devices/box-access.ts), actual sharing and manager state, runtime capabilities, health, lease state and the [provider access check](../apps/server/src/lib/agent/providers/access.ts). Distinguish visibility, use, management and ownership. Suppress inaccessible accounts. For a previously bound source that vanished, show a neutral repair without revealing a different member's data.
3. **Match source to location.** Validate billing mode, harness support, model policy, proxy support, session isolation, project location and tool needs. Reject external Pi without a usable explicit source in the managed organization profile. Preserve local Pi's independent login. Distinguish an authenticated account from a connected host and an available model.
4. **Present choices.** Group a saved key by its stable connection ID. Within it show eligible locations only when necessary. Preserve distinct personal account instances, even when names match. If files or trust boundaries differ, require an explicit destination. A matching display name is insufficient to merge identities.
5. **Rank only new work.** Use an explicit draft selection first, then a valid user preference for this workspace and context. Honor project constraints and assigned Bots before ranking. Otherwise suggest a single eligible choice. For several, put the user's current location or the relevant team default first and let them choose. Never let quota, sorting or late query completion replace an explicit selection. Even a single suggestion stays visible before send.
6. **Admit once.** Re-resolve at submit, after waking, on dequeue, on automated dispatch and before tool or proxy access. Compare the expected Bot revision, account identity, placement and model. Enforce the live grant, allowed models, caps and concurrency. Return a specific repair on mismatch without cross-account retry. The harness retains its inner loop.

### Contract and storage

- Use one additive, actor-scoped list of eligible choices plus repair states. Reuse runtime, computer, provider and model lookups. The client should receive a stable opaque choice reference, safe labels, ownership class, effective billing class, selected model, destination, capabilities, current state and permitted actions. Separate connection-wide reasons from per-destination reasons. Include a revision for detecting stale selections. Never send credentials, proxy tokens or full grant lists to the picker.
- Reuse the existing `runtimeId`, `agentRuntime`, `providerConnectionId` and model settings at admission. Keep the actual computer, provider account instance and effective billing provenance distinguishable. Where a CLI account can change in place, compare a server-owned opaque account reference or sign-in generation. Separate key rotation under the same connection from changing its owner, endpoint, allowed models or payer. Preserve existing stored IDs. Never persist a synthetic `#key:` picker value as a runtime ID.
- Carry the complete selection through [first Bot creation](../apps/web/src/views/onboarding/setup/CreateFirstBot.tsx), model requests, [workspace completion](../apps/web/src/app/workspace/WorkspaceOnboarding.tsx), the [introduction endpoint](../apps/server/src/routes/agent/routes-proactive.ts), normal turns and retries. A standalone first profile can exist without a runnable selection. An existing binding wins on reload. A conflict reopens the current selection without sending a second message.
- Scope recent choices and model cache by user, workspace, context, relevant computer, account or connection, and policy revision. Clear in-memory and persistent preferences on account change, sign-out and revocation. Treat old team-only preferences as untrusted hints. Invalidate affected entries on login, access, availability, key or model changes. Ignore late responses from the previous workspace or account. Preserve draft text and attachments within their original scope.
- Load the selected model list first. Avoid a live lookup per machine during background polling. An unknown quota is unknown. A transient catalog failure retains a disabled prior selection with retry. A supported runtime default is valid only when the selected connection and model policy permit it. Avoid paid probes on open, refresh and reconnect.
- Keep Ngertiin's current admission, event stream, persistence and recovery as the only run lifecycle. Inspect [chat launch](../apps/server/src/routes/agent/chat-launch.ts), [interactive execution](../apps/server/src/routes/agent/chat-post-run.ts), [trigger execution](../apps/server/src/routes/agent/trigger-run-execute.ts) and [proxy limits](../apps/server/src/lib/agent/providers/llm-proxy-usage.ts) together. Return or reattach to the same accepted run on duplicate submission. Reconcile ambiguous external effects before replay.

### When something goes wrong

| State or event | Expected behavior |
| --- | --- |
| Loading, partial outage or stale response | Keep the draft and selection. Show **Checking access** or retry. A known independent choice can be offered after verifying its own prerequisites. Never infer zero computers from a failed key query. |
| No host, or host exists without an account | Create only on an explicit request. First try to resume or add an account on the existing machine. |
| Double click, two tabs, two workers, lost creation response | Atomically reserve the self-service slot for the team and owner, with an intent ID. Return the same pending or existing computer on retry. Reconcile an orphaned container, join token and volume before any replacement. Apply the same discipline to an account add while allowing intentional additional accounts. |
| Provisioning, join delay, host update or no capacity | Display progress and a resumable status. Closing the dialog detaches the view. Show **Resume**, **Retry** or capacity guidance after a bounded wait. Never discard a previously usable volume. |
| Sleeping computer, offline laptop or stopped service | Wake the selected cloud computer once for authorized work. Respect manual stop and disable states. Show **Reconnect this Mac** for an offline device. Avoid creating a replacement or redirecting a scheduled run. Keep the existing [idle stop and pre-wake](../apps/server/src/lib/agent/devices/box-docker-sweep.ts) behavior where eligible. |
| Login cancelled, expired, rejected or completed in a second tab | Track the target account and attempt. Distinguish closing from success. Refresh the actual account state and model list. Discard stale callbacks. Clean up only a confirmed unfinished account owned by that attempt. Keep the previous working account. |
| Sign-in succeeds with a different identity, billing mode changes, or named key vanishes | Keep old work pinned and blocked. Show the difference and request an explicit change. Never take the account occupying the old slot on trust. |
| Agent unavailable, adapter outdated, required tool missing | Offer install or update where supported, with impact and recovery. Do not display a model that cannot run the requested task. |
| No models, invalid key, missing custom model IDs, policy denial | Offer the exact repair to an authorized manager. Other members see **Ask an admin** or an eligible personal path. No empty model dropdown or repeated pairing request. |
| Usage exhausted, service busy or provider outage | Distinguish waiting for capacity from a hard cap. Show reset time only when known. Retry on the same source if safe. Changing payer always needs an explicit choice. |
| Access revoked, member leaves, or device is shared while work is queued | Revoke future dispatch and proxy requests immediately. Request stop where applicable, distinguish stop requested from confirmed, and reconcile already issued operations. Invalidate sessions and cached access. Preserve authorized history and the retention policy. |
| Browser reload during start, duplicate send, or interrupted event stream | Reattach using the durable request and run identity. Show whether the message is unsent, accepted, waiting or failed. Never replay an uncertain tool action merely because the UI disconnected. |

### Changes to existing work

| User intent | Scope and side effects |
| --- | --- |
| Change model on the same account | Validate against that connection's live model catalog. Preserve the native session only when supported. Reconfirm any loss of capabilities relevant to this task. |
| Connect another account | Add a named agent instance on the existing private computer using the existing [pending instance ID](../apps/web/src/views/settings/BoxAgentSetup.tsx). Keep every other Bot and default unchanged. Offer signing back in to a matching account before creating another. |
| Change account, harness or payer | Preview the old and new account, payer, computer, available tools and affected work. Show whether recent conversation history would be sent to the new provider. Verify the user can disclose it. Start a fresh native session where required. A change sends no prompt by itself. |
| Move to another computer | Preview files that stay behind and any workspace destination. Use the [move flow](../apps/server/src/lib/claude-code-preview/runtime-move-target.ts) only when its checks pass. Transfer files through an explicit authorized action. Preserve transcript access, Bot identity, artifact links and the privacy scope of memories. Never copy browser sessions, logins or credential stores as part of a move. |
| Revoke, disconnect or remove | Distinguish sign-out, removing an account, stopping compute, revoking a grant, deleting a computer and erasing a volume. Show affected work and recovery paths. Security revocation takes effect immediately. Destructive deletion requires an explicit affected-resource preview and retention decision. |

Use a revision check to prevent concurrent edits. During an active turn, let it finish or request Stop and wait for confirmed termination before switching. On failed preparation retain the previous binding if still valid. After a partial move, recover the durable move state before permitting another. Show the blocked cause on the exact affected Bot or Task.

**Example preview.** “Switch this Bot from Claude Code on My cloud computer to Research on Team computer? Future calls use the organization API. This starts a new session. Recent chat history will be shared with the new provider. Files stay on My cloud computer.” Offer **Review history**, **Cancel** and **Switch** only after the destination passes privacy and project checks. A private DM whose destination would be shared must fail the eligibility check before this preview.

### Shared, project and background work

- **Bot and child Tasks.** Resolve the effective source through the existing parent chain. Preserve explicit child bindings where the product supports them. Show an impact list before changing inherited work. Do not let a missing parent, changed owner or deleted account turn a child into an unbound standalone task.
- **Channels and groups.** Only the selected Bot answers. Separate who sent the message, who owns the Bot, who may invoke it, who may use the source and who pays. A teammate's message cannot authorize using someone's personal provider login. Check the effective actor's current grants and the Bot's policy. When incompatible, block that invocation and offer the owner a team source. Never substitute the speaker's key or disclose private repair details in the group.
- **Code and projects.** Preserve [draft and project location constraints](../apps/web/src/components/agent/panel/useNewConversationRuntime.ts). A checkout on the Mac cannot be opened on the VPS just because its model is available. Offer reconnect or an explicit project move. Retain the current project, branch, checkout, attachment and model choices until a validated change commits. For comparisons, show each selected source and payer before parallel work starts.
- **Goals, Routines and queues.** Preserve the responsibility across a runtime outage. Revalidate [scheduled bindings](../apps/server/src/lib/agent/projects/routine-binding.ts), including account identity, model, device and folder, at each occurrence. Do not debit on a blocked attempt. Keep one actionable blocked status and a clear resume path. Preserve occurrence IDs across retries and explain skipped or pending work. Do not automatically replay missed external actions.
- **Fallback.** Preserve explicitly approved fallback only inside a proven equivalent authorization, billing, workspace and execution scope. Resolve inherited keys before evaluating it. Treat existing runtime-only fallback rules that cannot prove equivalence as suggestions requiring review. Block silent transfers across accounts, organizations, computers or projects. Reconnect and wake can reuse the same approved binding. Distinguish a retryable setup failure from a turn whose external effects are unknown.

## Delivery

All items below are open. The default recommendation is to deliver 1–3 together behind an incremental rollout, then qualify expanded placements. The demo should benefit before any installer or hosting change.

| Order | Work and implementation boundary | Exit condition |
| --- | --- | --- |
| 1. Establish one eligibility decision | Add shared fixtures for the six observed catalogs. Build the server projection from [runtime catalog](../apps/server/src/lib/claude-code-preview/runtime-catalog.ts), [local instances](../apps/server/src/lib/claude-code-preview/local-runtime-list.ts), membership, device grants, provider access, model policy and context. Compare it in read-only mode with the current choices. | Every denied pairing has a tested reason. No eligibility query starts a container, contacts a billable model or grants a right. |
| 2. Fix the first and returning chat | Replace the three readiness rules in [onboarding](../apps/web/src/views/onboarding/OnboardingFlow.tsx), [first Bot](../apps/web/src/views/onboarding/setup/CreateFirstBot.tsx), [Chief DM](../apps/web/src/components/channels/ChiefIntroduction.tsx) and the composer. Carry both IDs through model selection and submit. Preserve pending drafts and user-scoped preferences. | A user with a working account starts or resumes without the setup wizard. One compatible authorized key can start a permitted chat. A machine with no key never appears as a runnable model source. |
| 3. Reuse computers and accounts | Split add account, reconnect and create computer in [Settings](../apps/web/src/views/settings/AgentSection.tsx) and [add flow](../apps/web/src/views/settings/AddAgentDialog.tsx). Use the same actions from chat. Add durable deduplication and reconciliation around [Docker provisioning](../apps/server/src/lib/agent/devices/box-docker.ts). | Adding Codex to the demo's private computer changes neither the machine count nor Claude's binding. Retries and cancellation leave no duplicate or abandoned billable resource. |
| 4. Protect changes and automation | Apply the same authorization to existing-chat moves, inherited sources, groups, projects, fallback and scheduled dispatch. Introduce the impact preview and blocked-state repairs. Verify concurrent edits, stale sessions and cross-member cases. | No unapproved billing or destination change. No lost draft, silent replay, duplicate introduction or unintended credential reuse. |
| 5. Qualify deployment choices | Verify organization API use on approved isolated hosts, alongside existing explicitly shared work. Test [preflight](../deploy/production/preflight.sh), install, update, backup, restore and rollback with organization compute on and off. Offer an explicit installer choice after validation. | A second user cannot reach the first user's home, sessions or secrets. Private work never lands in the shared workspace. Upgrades preserve enabled services and existing computer volumes. |

**Release sequencing.** Apply server-side admission and privacy protections before exposing any new client choice. Steps 1–3 can initially improve the existing private computer path and accurately describe unavailable options. Gate changes to existing work on step 4 and newly supported destinations on step 5. Preserve read compatibility for existing web, Tauri and CLI clients. An old client submitting an ambiguous selection gets a recoverable error. Roll out first to fixtures, then an isolated self-hosted workspace, then the demo with an approved operator window. Keep a separate off switch for new placement options.

**Upgrade and rollback.** Inventory existing direct and inherited bindings, stale references, Box ownership, sharing grants and dependent schedules using counts. Preserve legacy IDs. Resolve an old preference only when its actor and source can be established. Recheck any ambiguous binding before new execution. Do not change container roles, move files, reassign accounts, purge volumes or change payer during upgrade. Back up application records and account for private computer volumes separately under the operator's retention policy. On rollback disable new choices, retain the server guards and current bindings, and make unsupported work read-only until repair. Never reset a user's login to fix a picker regression.

## Acceptance

Use an isolated fixture with an owner, a provider manager, a granted member, a restricted member and a second workspace. Include a key with a model list, one missing models, two accounts for one vendor, a sleeping computer, a device shared by grants and a project checkout. Use simulated providers for deterministic failures. With explicit permission, exercise separate real provider sign-ins and one real supported API turn, record the selected source, usage and resulting artifact, and verify no alternate account was charged. An untested combination stays marked unverified.

| Case | Required proof |
| --- | --- |
| 01 · Current demo, cold and warm login | One personal computer with existing accounts. Zero new computers and no mandatory setup. No bare organization Pi in chat. Admin sees how to configure team AI. |
| 02 · Organization-only installation | With a compatible grant and permitted execution scope, start a Bot without personal login. Without a grant, no connection details leak. Without isolation, the private message remains unsent. |
| 03 · Two computers, same key | One source in chat. Explicit location choice when files, trust or permissions differ. Verify the submitted runtime, key and model on the server. |
| 04 · Same vendor, two accounts | Distinct account labels. Add Codex beside Claude, then a second Codex account. Reopen the first Bot and verify original identity, file and billing source. |
| 05 · Admin and member permissions | Manage-only provider, use-only computer, revoked membership, shared Box, device manager and private bridge exercise distinct actions. Denied combinations also fail direct API requests. |
| 06 · Setup failure | Cancel login, expire a code, close the setup window, return after refresh, double-submit, race two workers, lose the join response and exhaust capacity. At most one default computer and one completed account per intent. |
| 07 · Transient catalog | Delay keys relative to runtimes and reverse the order. Disconnect during model selection. No flash of an empty setup, wrong account, extra call, vanished draft or selection after account switch. |
| 08 · Usage and revocation | Disable or rotate a key, remove a model, exhaust quota, revoke on dequeue and during a multi-step turn. Confirm no fresh unauthorized call or fallback, accurate partial usage, clear repair and preserved history. |
| 09 · Shared Bot and child Task | A second actor invokes a Bot, then loses access. Verify attribution, participant selection, private account restrictions and inherited key checks before and after failure. |
| 10 · Project, move and fallback | Wrong computer, same name, wrong folder, pending move, cancellation, changed checkout and unknown external effect. No misplaced file or duplicate action. |
| 11 · Scheduled work | Idle stop, authorized wake, offline laptop, revoked key and host restart. One occurrence, same destination and payer, with the Goal intact. |
| 12 · Upgrade and rollback | A personal-only install grows to two members. A mixed beta.3 install upgrades and rolls back. No inherited private credentials, unintended provisioning, service reactivation or lost volumes. |
| 13 · Rendered product | Exercise actual web and Tauri flows against the API in both themes, narrow widths and keyboard-only use. Compare Settings, first Bot, new and existing chat, project and Routine on the same fixture. Only intentional context differences remain. |

**Observe after rollout.** Count first-send success, setup prompts shown to already eligible users, creation versus reuse, abandoned setup, duplicate provision attempts, blocked reason, recovery and time to first reply. Split by entry point and deployment capability. Avoid message text, account names, provider secrets, file paths and raw IDs in analytics. Stop rollout on a cross-user disclosure, unintended payer or host change, duplicate billable work, or inaccessible retained data.

**Decisions for review.** The proposed defaults are to keep personal login on private computers, show Pi in details, allow organization funding on qualified private compute, and preserve the existing installer profile until an opt-in personal profile is tested. The first delivery needs no conversion of the organization service and no new paid Cloud offering.
