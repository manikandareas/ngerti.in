# Ngertiin Cloud implementation plan

**Planning revision · 23 December 2026 · source baseline `4836f1152f97`.** This revises the plan from `7a4a2464`, removed in `9f706c70`. All 19 delivery items remain open. Single-organization development continues. Prices, suppliers and release gates below are proposals for validation. This document authorizes no purchase, rollout or customer charge.

**Product goal.** A verified customer can start a private conversation with their Chief of Staff from a browser, ask it to produce a file and have a Routine continue while their laptop sleeps. Ngertiin supplies hosting, a private Computer and an AI allowance. Customers can bring their own account or Computer later. Preserve Bot identity and require an explicit choice before changing who pays.

**Recommended pilot.** Keep the application on the existing VPS. Use a dedicated InstaBox workspace for isolated Linux Computers and the existing Pi integration with DeepSeek Flash through Ngertiin's proxy. Enroll invited teams with capped grants. Begin with [CLOUD-1](#cloud-1--foundation-and-tenant-isolation) and qualify InstaBox before offering live AI on it. Test **Personal at Rp149,000/month** first after the unpaid pilot. Measure cost with every allowance consumed.

| Read this section                                                                                                      | Decision it supports                                                             |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Scope and decisions](#scope-and-decisions) and [deployment](#application-and-deployment)                              | Which existing product and deployment paths stay intact?                         |
| [Customer journey](#customer-journey) and [data and access](#data-and-access)                                          | Which action starts work, and who may use each Computer and account?             |
| [Metering and billing](#metering-and-billing) and [managed AI](#managed-ai)                                            | How are requests authorized, priced and reconciled?                              |
| [Cloud Computers](#cloud-computers)                                                                                    | Why InstaBox, and what happens on sleep, failure or departure?                   |
| [Pricing proposal](#pricing-proposal) and [unit economics](#unit-economics)                                            | What does a customer buy, where does the money go, and when do costs break even? |
| [Operator back office](#operator-back-office)                                                                          | What can support, finance and infrastructure operators see or change?            |
| [Delivery sequence](#delivery-sequence), [verification](#verification-and-rollout) and [decisions](#decision-register) | What needs to be built, tested and approved?                                     |

## Scope and decisions

- **Requested scope.** Commercial hosted multi-tenancy, managed AI without a customer key, Cloud Computers, billing and a private back office for users, usage, tokens, Computers and activity.
- **Product constraints.** Preserve verified accounts, membership, existing installations, private DMs, scoped memory and artifacts, the selected account and per-use approval for saved website credentials. One application lifecycle owns admission, queueing, events, cancellation, scheduling and recovery.
- **Proposed architecture.** Keep one server and customer app. Extend existing runtime, Computer and billing modules. Add a separate operator UI. Use the existing organization (`teamId`) as the tenant and payer, including a solo workspace. Give each eligible member a private Computer on demand. Several of that member's Bots can use it.
- **Open decisions.** Provider qualification, processing location, pricing, credit terms, retention, merchant approval, pilot limits and operator responsibilities remain subject to the [decision register](#decision-register).

### Current implementation to reuse

These observations describe the source revision above. Verify the deployed revision independently. The linked [quickstart](../apps/docs/get-started/quickstart.mdx) and [Computers guide](../apps/docs/computers/overview.mdx) describe customer-facing concepts.

| Area       | Existing behavior                                                                                                                                                                                                                                                                                          | Cloud change                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Deployment | [Instance mode](../apps/server/src/config/platform.ts) defaults to `multi_tenant`. [Single-org policy](../apps/server/src/lib/instance/policy.ts) and the [installer](../deploy/production/README.md) restrict setup.                                                                                      | Opt in to managed services separately. Existing multi-org deployments must acquire no platform costs on upgrade.         |
| Identity   | [Team records](../apps/server/src/lib/identity/shared.ts) already carry membership and optional Box limits. `summarizeBilling()` returns full access for compatibility.                                                                                                                                    | Resolve entitlements independently on the server.                                                                        |
| Onboarding | [First Bot](../apps/web/src/views/onboarding/setup/CreateFirstBot.tsx) supports a profile without an account. [First chat](../apps/web/src/views/onboarding/setup/useFirstChatRuntimes.ts) lists usable private accounts owned by the member.                                                              | Represent an eligible managed offer before any runtime exists. Resolve it only on explicit start.                        |
| Placement  | [Runtime binding](../apps/server/src/lib/claude-code-preview/runtime-binding.ts) checks all actors. [Eligibility](../apps/server/src/lib/claude-code-preview/chat-eligibility.ts) distinguishes private sign-ins and connection scope.                                                                     | Preserve private versus shared placement, model readiness and billing identity through queued work and moves.            |
| AI         | [Provider access](../apps/server/src/lib/agent/providers/access.ts), [dispatch](../apps/server/src/lib/agent/providers/turn-dispatch.ts) and [Pi session setup](../apps/runtime/image/pi-session.mjs) support proxy tokens and compatible org keys.                                                        | Supply a platform-owned binding with one approved upstream and a restricted model catalog.                               |
| Usage      | [Proxy usage](../apps/server/src/lib/agent/providers/llm-proxy-usage.ts) can default missing `cost_usd` to zero. [Writes](../apps/server/src/routes/internal-llm-proxy.ts) are asynchronous. [FinOps](../apps/server/src/lib/agent/finops-fold.ts) estimates cost.                                         | Add durable settlement. Keep [Settings → Usage](../apps/docs/account/usage.mdx) estimates separate from customer debits. |
| Computers  | [Docker](../apps/server/src/lib/agent/devices/box-docker.ts) takes precedence when configured without a team account. [InstaBox](../apps/server/src/lib/agent/devices/box-instabox-limit.ts) checks team vCPUs. [Wake](../apps/server/src/lib/agent/devices/box-wake.ts) branches by provider and account. | Select the funded provider explicitly. Check managed quotas before every create, resume and wake.                        |
| Payments   | [Box routes](../apps/server/src/routes/teams/box-billing.ts) call an external service for vCPU plans. [Billing UI](../apps/web/src/views/settings/BillingSection.tsx) covers Box usage.                                                                                                                    | Verify live customers and writers before introducing a new catalog or processor.                                         |
| Operators  | [Admin routes](../apps/server/src/routes/admin.ts) expose directory, FinOps and support operations. [Access](../apps/server/src/routes/admin/auth.ts) uses cached team membership.                                                                                                                         | Restrict the existing endpoints and implement revocable operator capabilities before deploying the UI.                   |

## Application and deployment

### Repository responsibilities

| Location                                            | Intended responsibility                                                                                                                                                                                                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/server`                                       | Keep identity, authorization, admission, queue, recovery and scheduling here. Register Cloud services at startup. Enforce decisions on the server even for direct API or CLI calls.                                                |
| `apps/server/src/lib/instance`                      | Resolve deployment policy and public capabilities. A self-hosted installation needs no Cloud credentials, billing database records or outbound billing calls.                                                                      |
| `apps/server/src/lib/billing`                       | Own customer mapping, subscriptions, plan versions, payment events, invoices and manual grants. Adapt the existing billing service or the chosen processor.                                                                        |
| `apps/server/src/lib/entitlements`                  | Derive which managed features and resource limits apply to a team, member and time period. Apply suspensions and explicit overrides.                                                                                               |
| `apps/server/src/lib/metering`                      | Own reservations, usage events, credit entries, compute intervals, storage measurements and reconciliation.                                                                                                                        |
| `apps/server/src/lib/agent/providers` and `devices` | Extend the existing provider and Computer integrations. Keep managed AI and capacity logic close to their respective dispatch paths.                                                                                               |
| `apps/web/src` and `apps/desktop`                   | Reuse onboarding, Bot creation, provider and Computer selection, Plan & usage, and recovery states. Keep Tauri an account client.                                                                                                  |
| `apps/admin` (new)                                  | Separately deployed internal UI using protected server routes. Organize around customer lookup, operational exceptions and audited actions.                                                                                        |
| `deploy/cloud` (new)                                | Cloud-specific configuration, preflight checks, routing, worker connectivity, backup and restore instructions. Reuse release images and compatible Compose definitions from [production](../deploy/production/docker-compose.yml). |

Start with backend modules. Extract a package once separate consumers need the same stable implementation. Create a separate service only when independent scaling, ownership or a smaller credential boundary justifies its deployment and recovery cost. Keep a dedicated customer stack as a future option for contractual isolation needs.

### Deployment profiles

| Profile                          | Activation                                              | Behavior                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Self-hosted, single organization | `single_org`                                            | Existing setup, optional org runtime, personal Computers, optional Docker Computers and customer credentials. Preserve current operator choices. |
| Existing multi-organization      | `multi_tenant` without Cloud opt-in                     | Preserve existing capabilities and any explicitly configured integrations. No new plans, automatic grants or platform model calls.               |
| Ngertiin Cloud                   | `multi_tenant` plus proposed `NGERTIIN_CLOUD_ENABLED=1` | Load Cloud policies. Expose managed features only to eligible organizations. Enable pilot grants and paid checkout independently.                |

Reject contradictory Cloud and single-org settings at startup. Cloud preflight checks required secrets, allowed origins, price catalog, accounting storage, worker isolation and provider reachability for enabled services. Reject incomplete paid configuration. A temporary provider outage should leave sign-in, support, history, export and cancellation available.

```text
Customer web / Tauri                  Operator app on a separate origin
         |                                          |
   Workspace API                        Restricted admin API
         |                                          |
         +----------- Ngertiin server --------------+
                 |           |              |
       MongoDB / Redis    LLM proxy     Compute provisioning
       Object storage        |              |
       Billing adapter    DeepSeek      InstaBox workspace
              |                             |
       Payment processor                Private Computer
                                        per (team, member)
```

Host the Cloud API, queue, scheduler, proxy, billing, MongoDB, Redis and object storage on the VPS initially. Separate secrets, databases, domains, backups and deployment networks from the existing single-org installation. Leave the single-org shared runtime and Docker Computer profiles disabled for Cloud. Keep the admin entry point private and restrict access to its API at both ingress and server. Run agent workloads outside the application host. A private Computer connects through the existing authenticated transport. It receives narrowly scoped run capabilities and has no direct access to application databases, payment credentials, host management APIs or platform provider keys.

Start with one backend replica while [turn leases](../apps/server/src/lib/agent/providers/turn-lease.ts) and [Computer creation guards](../apps/server/src/routes/agent/routes-devices-box.ts) are process-local. Make credit and resource reservations durable from the first pilot. Before multiple replicas, move active admission locks and lease renewal to shared storage, fence stale workers, test reconnect routing and prove recovery across two backends. Adding replicas alone does not meet this requirement.

## Customer journey

1. **Join or create.** Keep [onboarding](../apps/web/src/views/onboarding/OnboardingFlow.tsx) and the existing verification flow. Joining an invitation or eligible workspace keeps its membership and billing account. Creating a workspace starts with its name. An invitation, sign-in or plan assignment alone spends nothing.
2. **Keep desktop optional.** Browser users need no installation. [Desktop setup](../apps/web/src/views/onboarding/setup/AgentSetupFlow.tsx) can present [Computer mode](../apps/web/src/views/onboarding/setup/ComputerStep.tsx) before first Bot setup or after joining. Thin client runs work remotely. Device Bridge adds separately authorized Mac interaction, including scoped file transfers. Respect [Mac permissions](../apps/web/src/views/onboarding/setup/MacAccessStep.tsx) and the Thin client fallback when bridge setup is skipped. Full local runs on the Mac and retains its own account readiness checks. Cloud enrollment never changes the device mode.
3. **Create the private Bot.** Preserve the name, avatar and existing Chief of Staff identity. **Set up later** or **Create … without an account** saves only the profile. The user can return through Home → Meet → [Start chat](../apps/web/src/components/channels/ChiefIntroduction.tsx). Members joining a team can start there directly.
4. **Choose the account and model.** Offer **Ngertiin AI** when eligible, with the model, private Computer, AI credits, available hours and processing notice visible. Keep **Connect account**, [Use team AI](../apps/web/src/views/settings/AddAgentChoice.tsx), existing sign-ins and own Computers available when authorized. Team AI uses administrator-granted credentials. A platform-funded choice must never replace a selected account after a picker refresh.
5. **Start the selected work.** Only **Create & start chat**, **Start chat** or an explicit **Send** with the managed choice initiates first-use provisioning. A greeting may spend AI credits. Disclose this before confirmation. Later scheduled work requires an existing authorized binding. Opening a picker, saving a profile, reconnecting or refreshing cannot create a machine or send a greeting.
6. **Return and recover.** Show progress through preparing, connecting, ready and queued. Reopen the same operation after refresh. Show a useful action for capacity, authentication, quota or provider failures. Retry only the failed step once its outcome is known. Keep the private disk on idle pause and the same Bot and DM after wake.
7. **Manage and leave.** Show included and purchased credits, Computer time, disk, pending usage and renewal in Plan & usage. Give owners invoices and purchase controls. Show the cutoff and retention window before canceling. Preserve permitted history, export and support.

### First managed start

The [introduction endpoint](../apps/server/src/routes/agent/routes-proactive.ts) accepts a profile without a runtime and returns `started: false`. An actual introduction requires a ready private runtime. Never invent a runtime ID for a machine that does not exist.

- Add a proposed server-side start operation keyed by team, member and client request ID. Save the chosen offer, Chief revision, intended Bot or Task, model, payer and authorization revision. Persist the initial request once. Distinct user messages keep distinct IDs even when they share one allocation.
- Check eligibility and reserve capacity. Reuse or create the member's Computer. After authenticated join, resolve the actual Pi runtime, managed connection and allowed model. Validate current membership, owner, `expectedChiefRevision`, binding and balance again. A stale choice returns to review without starting a different Bot.
- Hand off to the existing introduction or Task queue, deduplicating the greeting by Chief revision and pending onboarding state. Record the resulting session and run. Keep the profile-only path available when Cloud is down.
- Exercise the web and Tauri paths in Paper and Ink. Verify a double click, refresh during setup, an unavailable selected account, a changed Chief and reconnect after a deferred profile.

### Placement and changes

| Requested work                              | Allowed execution and payer                                                                                                                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private Chief, DM or owner-only Task        | Member's private Computer and expressly selected eligible account. Managed AI uses that team's allowance.                                                                                                                                                                                               |
| Same owner's additional Bots and Routines   | Reuse the same Computer within this team. Preserve per-session transcripts, native sessions, file grants and memory. Serialize foreground input. Count a running machine only once during overlapping Tasks.                                                                                            |
| Another actor participates in a Bot or Task | Require a shared Computer, an organization connection and current grants for every actor. Refuse private placement with `team_source_required`. A Team plan never converts a personal disk into a shared disk.                                                                                          |
| Team-owned work                             | Preserve existing eligible [org runtime](../apps/docs/computers/org-runtime.mdx) or customer-managed shared placements. An isolated managed Team Computer needs a separate decision.                                                                                                                    |
| Change account, model or Computer           | Use [move review](../apps/server/src/lib/claude-code-preview/move-review.ts) and [move authorization](../apps/server/src/lib/claude-code-preview/runtime-move-target.ts). Explain the new payer, session continuity, files and affected descendants. Recheck the revision at commit. Keep Bot identity. |

Recheck [Routine placement](../apps/server/src/lib/agent/routine-placement.ts), [project bindings](../apps/server/src/lib/agent/projects/routine-binding.ts) and inherited child Tasks before charging or waking. A member losing access blocks new work. Keep a stopped turn distinct from canceling a continuing responsibility or a schedule. Only the selected group member answers.

## Data and access

### Tenant boundary

Use the existing team as the billing account's scope. Keep user identity global and membership team-specific. A person in two organizations has two independent sets of grants, budgets, managed Computers and usage. An organization owner change preserves the billing account and requires an explicit billing-contact update. No new identity store or parallel tenant directory is needed for the pilot.

For each operation, derive the tenant and actor from authenticated membership and the resource's persisted owner and binding. Validate the requested organization against both. Reject missing or mismatched scope for managed resources. Never infer the paying organization from the last workspace selected in a client. Carry the original owner, initiating actor, Bot, Computer, run and effective payer separately through background work.

Apply the same checks to list, search, detail, write, stream replay, downloads, signed URLs, exports, caches, queues and background jobs. Include projects, conversation descendants, private memory, OAuth connections, Computer grants, marketplace tools and object storage. Keep personal records private inside a team. Use [Computer grants](../apps/server/src/lib/agent/devices/box-access.ts) and [credential inheritance](../apps/server/src/lib/agent/db/credential-source.ts) as starting points. Test users with overlapping memberships as well as unrelated tenants.

### Proposed persistent records

Use existing MongoDB conventions and additive migrations. Keep financial records and allocation claims in durable storage. Use Redis for short-lived coordination and cache invalidation. Losing Redis must never recreate a grant or erase a charge. Names below describe responsibilities and uniqueness requirements. Consolidate records where a single atomic document is sufficient.

| Record                      | Key and minimum contents                                                                                                        | Invariant                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Billing account             | Unique `teamId`, customer reference, billing contact, currency, status                                                          | One active payment authority per team. Never move a customer by matching an email.                                               |
| Plan version and assignment | Immutable version, effective dates, team, period, source, external subscription ID                                              | One effective assignment per instant. Preserve the exact terms applied to prior periods.                                         |
| Entitlements                | Team, revision, source, limits, member overrides, expiry, suspension state                                                      | Derivable from successful payments or explicit grants. An absent or stale paid decision cannot authorize new spend.              |
| Managed binding             | Team, opaque connection ID, catalog version, allowed models, access rules and status                                            | Platform secret reference is resolved server-side. Customer settings cannot mutate the destination or credential.                |
| Credit entries and holds    | Team, funding bucket, integer amount, operation key, state, original entry, recorded time                                       | Append grants, debits, expiries, reversals and corrections. Reconstruct balances from posted entries and outstanding holds.      |
| Usage                       | Team, source, operation ID, run, actor, model or Computer, measured units, tariff version, provider reference, settlement state | One billable event per logical operation. A run can contain many model requests. Record unknown usage explicitly.                |
| Managed Computer allocation | Team, member, device, provider resource ID, generation, current state, lease, disk and capacity                                 | Enforce a unique live claim per (team, member), including creation. Retain retired generations for reconciliation.               |
| Managed start               | Team, member, request ID, intent, profile revision, offer, allocation generation, queue reference and result                    | Coalesce retries without dropping distinct requests. Never replay an uncertain dispatch.                                         |
| Resource intervals          | Allocation generation, provider event ID, timestamps, billable seconds, excluded seconds, storage size, billing period          | Deduplicate observations, split at period boundaries and explain provider versus customer differences.                           |
| Payment event inbox         | Processor, environment, unique event ID, received time, processing state, resource revision                                     | Durable deduplication before acknowledging delivery. Business keys prevent two distinct events from crediting one invoice twice. |
| Operator audit              | Operator, capability, action, target, reason, request ID, safe change summary, outcome and time                                 | Append-only. Link sensitive actions to the relevant adjustment, incident or support case.                                        |

### Admission and API changes

1. Authenticate and authorize the operation under today's team, Bot, provider and Computer rules. A paid plan grants no extra access to another person's data or device.
2. Resolve which resources Ngertiin pays for. Check the applicable entitlements, credit availability, member and team limits, abuse controls and service health. Return a stable reason with the allowed next action.
3. Reserve scarce resources atomically before the external operation. Use durable operation IDs across queue retries. Recheck current grants and suspensions before dispatch, each managed model call and every Computer wake. Never charge a rejected request.
4. Reconcile the actual outcome on success, cancellation, disconnect and restart. Keep cancellation, confirmed stop and unknown outcome distinct. A paused paid feature must still allow cancellation and cleanup.

### Proposed API contracts

| Surface           | Proposed contract                                                                                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace         | Add a team-scoped Cloud capability and usage summary, including selected funding source, allowance, held amount, next reset, active allocations and permitted actions. Return safe member and administrator views.                                                     |
| Billing           | Add team-admin checkout and portal operations with server-approved plan IDs, plus read-only invoice status. Preserve existing Box routes where required by older clients. Keep processor callbacks outside user and operator sessions.                                 |
| Managed resources | Reuse the provider picker and Computer lifecycle APIs. A repeated start or send returns the existing operation and its state. Hide raw provider keys, billing system identifiers and control-plane addresses.                                                          |
| Errors            | Distinguish `managed_ai_exhausted`, `computer_quota_reached`, `cloud_capacity_unavailable`, `billing_action_required`, `usage_pending` and `workspace_suspended`. Preserve existing access, offline and provider errors. Include reset or retry times only when known. |
| Permissions       | Update the [route policy](../apps/server/src/routes/workspace-route-policy.ts), [access inventory](../apps/server/src/routes/route-access.json), CLI scopes and web client types together. Keep operator endpoints inaccessible through the workspace relay.           |

## Metering and billing

### Who pays

| Selected model source                | Computer          | AI cost                                     | Compute and persistent disk |
| ------------------------------------ | ----------------- | ------------------------------------------- | --------------------------- |
| Ngertiin AI                          | Ngertiin Cloud    | Team AI credits                             | Team Cloud allowance        |
| Customer API key or personal harness | Ngertiin Cloud    | Customer's chosen provider account          | Team Cloud allowance        |
| Customer API key or personal harness | Personal Computer | Customer's chosen provider account          | Customer infrastructure     |
| Ngertiin AI                          | Personal Computer | Team AI credits if explicitly enabled later | Customer infrastructure     |

Start managed AI on approved Cloud Computers. Validate narrowly scoped proxy access before allowing it on customer-controlled machines. Keep separately funded external Computers distinct from platform-funded capacity. Shared work retains the approved org payer only while all participants still qualify. Automated work uses the same binding and limits. Reject an unavailable binding and explain how to restore access.

### Credit accounting

Keep the provider's cost, the customer's credit tariff and the money received as three separate amounts. Store money in explicit currency units and credits in integer subdivisions. Define rounding and effective timestamps once per tariff. Use UTC for event times, the assigned period for plan resets, and the provider's documented rate window for procurement costs.

1. **Fund.** Post manual pilot grants or a paid allowance once per funding source and period. Track included credits and purchased top-ups in distinct buckets with explicit validity. Show expiry and spending order before purchase.
2. **Reserve.** For each authorized model request, estimate a safe upper bound using validated input size, enabled features, output cap and tariff. Restrict output if the remaining allowance cannot fund the full request. Reject unbounded requests. Atomically check and hold against team, member and run limits before forwarding.
3. **Measure.** Record a durable request ID before contacting the provider. Bind it to the logical model call within the run. A transport retry must reuse the ID, while a new tool follow-up receives a distinct ID. Verify this behavior in Pi and the proxy before charging real credits. Capture provider request ID when available, model, timestamp, cache hit and miss tokens, output tokens, status and tariff. Keep prompt bodies, completions and raw credentials out of accounting.
4. **Settle.** In one transaction post actual usage, debit the funded buckets, release any surplus hold and mark the operation settled. Deduplicate retries. Replaying a completed event returns its existing result. Use compensating entries for corrections.
5. **Resolve uncertainty.** Release a hold immediately for a confirmed pre-dispatch refusal. After ambiguous timeouts, partial streams or a crash after dispatch, mark the operation pending and reconcile before retrying. Bound the review window. If evidence remains unavailable, release the customer's hold under the agreed policy, record the platform loss and alert on recurrence.
6. **Reconcile.** Compare daily totals by provider, model and rate period against available provider reports. Rebuild account balances and compare usage with posted entries. Route discrepancies to Finance. Never bill twice from the proxy and the runtime token summary.

**Recovery rule.** If an upstream request might have succeeded, never forward it again solely because the client reconnected. Where the provider supplies aggregate reports only, use them to detect discrepancies at account level. Never allocate an unexplained difference to a specific customer.

**Worked acceptance case.** A workspace has 100 test credits. Two concurrent calls request holds of 70 and 50. If the first wins, 30 remain available and the second must wait or be refused. The first settles at 42, releasing 28. The available balance is 58. Replaying settlement keeps it at 58. A later confirmed refund of 10 raises it to 68 once. These figures test accounting only.

### Compute, storage and economics

- Maintain two clocks. **Provider cost** follows supplier-reported running seconds, storage, transfer and chargeable events. **Customer time** starts at readiness for requested work and ends at confirmed pause or stop. Include the disclosed idle interval. Exclude provisioning, failed boots, maintenance, speculative pre-wake before the scheduled run and provider delays beyond a requested stop deadline from customer charges. Record exclusions as platform costs.
- A disconnection alone never closes an interval. Use the last confirmed state, mark disputed time pending, cap customer debits at the authorized allowance and reconcile with the provider. One Computer running for 30 minutes with three Bots uses 30 Computer minutes. At the pilot size this costs one vCPU-hour plus two GiB-hours of memory.
- Reserve concurrency and the next bounded interval before start. Extend before expiry only within quota. Enforce an independent stop deadline if renewal fails. Keep the provider spend cap below the approved cash exposure. Confirm runtime limits work during backend outages before accepting paid traffic.
- Split running intervals and allocated disk GiB-hours at the customer period and provider UTC month boundaries. Measure startup, warm wake, idle, failed starts, retained disks, egress and platform losses separately. Keep [Box samples](../apps/server/src/lib/agent/devices/box-usage-history.ts) for charts. Settle against durable intervals and provider observations.

### Subscription lifecycle

Start the pilot with an explicit manual plan and no automatic renewals. Use the [pricing proposal](#pricing-proposal) for cost tests. Enable one approved SKU first. Keep allowances configurable by version. No unlimited usage, automatic overage charge or production price is assumed.

| Event                                 | Required effect                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkout initiated                    | Validate the team administrator, product, currency and amount server-side. Reuse an outstanding checkout attempt. A browser redirect grants no credit.                               |
| Confirmed purchase or renewal         | Verify the payment event, reconcile with the processor and apply the period or top-up exactly once. Refresh entitlements and issue a receipt.                                        |
| Delayed, duplicate or reordered event | Persist, deduplicate and compare authoritative subscription state. Never reactivate a canceled account from an old event.                                                            |
| Failed renewal                        | Notify billing contacts, show the agreed grace deadline and block new managed spend at cutoff. Preserve account recovery, payment and permitted export.                              |
| Downgrade or cancellation             | Schedule the effective change. Show resources above the new limit and let the customer choose what to keep. Pause excess managed work safely. Retain disks for the disclosed window. |
| Refund or dispute                     | Link compensating entries to the original payment. Freeze disputed unused grants where appropriate and route consumed credits for review. Keep prior transactions intact.            |

Before enabling payments, inventory every reader and writer of `boxVcpuLimit`, `NGERTIIN_BILLING_URL` and legacy billing fields, including [voice transcription](../apps/server/src/routes/voice-transcriptions.ts). Choose one writer for each team. Shadow-read the new result first and investigate mismatches. Preserve existing paid periods, invoices and access. Avoid forwarding workspace bearer credentials to a payment processor.

## Managed AI

**Proposed pilot path.** The customer selects Ngertiin AI. The Bot runs Pi on the allocated Computer. Pi uses the per-run proxy and the server calls the approved DeepSeek Flash model. The customer sees the provider, model and credit source in details. The model identity and tariff are versioned independently from the display name.

- **Ownership.** Extend [provider types](../apps/server/src/lib/agent/providers/types.ts) with an explicit platform-managed backing or a separate managed binding resolved by the same dispatch service. Keep the team grant and platform credential separate. Existing organization admins can manage ordinary org connections. Close every edit, archive, endpoint override, model override and secret-export path for the platform binding. Delegate only permitted member spending controls.
- **Authorization.** Resolve the binding on the server for [interactive turns](../apps/server/src/routes/agent/chat-post-run.ts), [queued work](../apps/server/src/routes/agent/session-queue-turn.ts) and [triggered runs](../apps/server/src/routes/agent/trigger-run-execute.ts). Check the [fallback path](../apps/server/src/routes/agent/trigger-run-prepare.ts) before it can wake a billable machine. Preserve explicitly configured customer behavior within the same authorized funding boundary.
- **Proxy.** Restrict managed traffic to a fixed upstream, approved operation, content type, allowed model and bounded fields. Reject redirects, arbitrary paths, extra paid features and customer-supplied upstream credentials. Scope tokens to the current team, actor, run, binding and Computer. Expire them on completion or revocation. Apply request, token, concurrency and spend caps even when a user can run commands inside the Computer.
- **Cost.** [DeepSeek's compatible API](https://api-docs.deepseek.com/) must pass the existing Pi flow on an isolated Computer. Validate streaming, tool calls, cancellation and follow-ups end to end. Its [usage schema](https://api-docs.deepseek.com/api/create-chat-completion/) distinguishes cached and uncached prompt tokens. Store both, count output once and use the effective [provider rates](https://api-docs.deepseek.com/quick_start/pricing/) including time-based pricing where applicable. Verify the provider report independently of the application estimate.
- **Privacy.** Review [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) for the chosen market and account before sending customer data. Explain what is sent, where it is processed and the applicable controls. Reuse [versioned AI notices](../apps/server/src/lib/identity/ai-consent.ts). Enforce the applicable decision at dispatch for all clients and scheduled work, including requests without the optional [consent header](../apps/server/src/middleware/auth/core.ts). Never send saved website credentials to the model.
- **Outage.** A disabled model, unpriced request, missing consent or exhausted allowance stops the next managed provider call. Keep prior results and a clear recovery action. Never substitute a personal subscription or another paid model.

### DeepSeek procurement assumptions

Use `deepseek-flash` as the candidate alias. Record the actual model revision, request time, tariff, cache hits, cache misses and output independently. The [DeepSeek rate card](https://api-docs.deepseek.com/quick_start/pricing/) checked on 23 December 2026 lists these USD costs per million tokens.

| Flash usage    |  Peak | Off-peak |
| -------------- | ----: | -------: |
| Cached input   | 0.006 |    0.003 |
| Uncached input |  0.30 |     0.15 |
| Output         |  1.20 |     0.60 |

Published peak windows are 01:00–04:00 and 06:00–10:00 UTC on weekdays excluding Chinese public holidays. Version the source calendar and rates. Recheck both before deployment and reconcile against provider reports. Do not promise a fixed number of messages. At peak rates, 3 million uncached input tokens and 500,000 output tokens cost USD 1.50. Repeated tool calls, long contexts and background work can use that amount at very different speeds.

For the pilot, model one AI credit as USD 0.01 of metered Flash usage, with fractional consumption accumulated at full precision. Keep internal amounts in integer nano-USD or an equivalent exact unit. Round only for display. A Personal grant of 150 credits caps modeled upstream cost at USD 1.50. Never change the conversion for an existing grant without the agreed terms. A missing price or usage breakdown remains pending. Do not derive a customer debit from a zero-valued estimate.

## Cloud Computers

### Hosting decision

Use the current VPS for application services. Keep local Docker Computers available for self-hosting and trusted internal evaluation. Place managed customer execution on **InstaBox** first, subject to qualification. No customer workload may fall back to the app host or to a different provider on failure.

The read-only VPS review on 23 December 2026 found 8 vCPUs, about 32 GiB RAM, 20 GiB available and 294 GiB of free disk. The host ran 31 containers and no managed Cloud Computers. Across 946 ten-minute observations on 17–23 December, mean CPU idle was 69.82% and mean CPU steal was 15.80%. The guest had no exposed `/dev/kvm`. The inspected backend revision differed from this source baseline. These are capacity observations from a shared host, without a load test. Begin local tests with at most two concurrent trusted Computers. The configured limit of eight at 1.5 CPU and 2 GiB each is an admission ceiling. It provides no evidence of tenant isolation or sustainable concurrency.

| Candidate                                            | Approximate CPU and RAM cost per running hour, 2 vCPU and 4 GB | Reason to keep or defer                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [InstaBox](https://instabox.sh/docs/account/pricing) |                                                      USD 0.017 | Existing integration, [Linux VM with own kernel and desktop](https://instabox.sh/docs/machines/linux), persistent storage and [per-customer usage](https://instabox.sh/docs/use-cases/multi-tenant-compute). Qualify first.                              |
| [Boat Small](https://docs.boat.dev/pricing)          |                                                      USD 0.018 | Revisit for storage-heavy fleets. [Stopped disks](https://docs.boat.dev/snapshots/stop) are guaranteed for at least 14 days. Durable saved snapshots for new accounts require a higher plan. Validate long absences, process recovery and resume quotas. |
| [machine0](https://machine0.io/pricing)              |                                                      USD 0.052 | Consider [Singapore](https://machine0.io/about) if latency or location rules require it. Stopped machines still incur compute charges. Suspend has different storage and process behavior.                                                               |
| [Daytona](https://www.daytona.io/pricing)            |                                                     USD 0.1656 | Reconsider if workload-specific capabilities or negotiated rates justify the difference. Check [paused disk billing](https://www.daytona.io/docs/billing).                                                                                               |

These are reference rates checked on 23 December 2026. Minimums, storage, transfer, starts, regional availability and performance differ. Reassess dedicated workers when measured monthly fleet cost justifies operating isolated hosts.

### InstaBox integration

1. **Provisioning authority.** Use a dedicated provider workspace per environment. Store its least-privilege key on the server. Keep unrelated secrets out of the workspace. [Provider guidance](https://instabox.sh/docs/use-cases/multi-tenant-compute) describes one workspace serving many customers. Verify [terms](https://instabox.sh/terms), support and data processing obligations before external use. Never share the account or sell direct provider access.
2. **Offer and ownership.** Extend [Box configuration](../apps/server/src/config/box.ts), [creation](../apps/server/src/lib/agent/devices/box-instabox-create.ts) and [account resolution](../apps/server/src/lib/agent/devices/box-instabox-account.ts). Bind managed orders to the platform account. Reject user-supplied account IDs, machine IDs, placement overrides and sharing. Keep customer-funded InstaBox accounts on their existing path. Add a narrow member operation to [device routes](../apps/server/src/routes/agent/routes-devices-box.ts) where self-service currently favors Docker. Reuse an eligible existing allocation or show a conflict when a different private Box already occupies its slot.
3. **Size and join.** Request the [paid 2 vCPU / 4 GiB size](https://instabox.sh/docs/machines/sizes) explicitly, with 20 GiB persistent `/data`. Verify allowed specs before ordering. A default 4 vCPU / 8 GiB machine would double compute cost. Start with the existing [agent-browser template and installer](../apps/server/src/lib/agent/devices/box-instabox-client.ts). Pin tested revisions where supported. Keep `vault: false`. Correlate server-owned, opaque team, device, member and allocation-generation identifiers. Validate ownership in the application before every operation. A provider label alone grants no access.
4. **Idle policy.** [Creation](../apps/server/src/lib/agent/devices/box-instabox-create.ts) currently attempts `setAutoSuspend(0)`. The [free sweep](../apps/server/src/lib/agent/devices/box-free-sweep.ts) skips teams with `boxVcpuLimit`. The [Docker sweep](../apps/server/src/lib/agent/devices/box-docker-sweep.ts) uses 15 idle minutes and a three-minute Routine pre-wake. Implement one managed policy for trial, pilot and paid Computers. Default to 15 idle minutes, with a tested [provider backstop](https://instabox.sh/docs/machines/auto-pause) for lost control. Protect silent model waits, tools, active terminal and desktop work. Heartbeats alone must not extend paid time indefinitely.
5. **Scheduled work.** Reauthorize the saved placement before pre-wake and again before the turn. Start with a three-minute lead, then tune to measured boot latency. Deduplicate overlapping Routines and interactive wakes. Exclude speculative warm-up from customer time. A canceled schedule cannot launch work. Avoid probes that implicitly resume a machine.
6. **Inventory and recovery.** Match provider machines to persistent generations, including deleted machines with historical usage. Reconcile unknown creates before retry, missing joins, duplicate machines, pauses, storage sync, snapshots and orphan resources. [Storage and retention](https://instabox.sh/docs/machines/storage) keeps disks by default and offers no region selector. Measure Indonesian desktop latency and document actual processing locations. If location requirements cannot be met, defer enrollment or requalify another provider.

### Lifecycle and failure handling

| Stage                | Required behavior                                                                                                                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requested            | Authorize the member, resolve the team and reserve quota. Use an atomic unique claim for the pilot member allocation and a stable provider operation ID. Coalesce double sends, refreshes and parallel workers.                                          |
| Provisioning         | Create the isolated environment with a verified template revision, private disk, scoped network rules, resource limits and one-use join token. Persist the provider reference. On timeout inspect by persisted operation metadata before ordering again. |
| Ready                | Confirm expected owner, device identity, generation and harness readiness. Recheck eligibility and deliver the queued request once. A late join from an obsolete allocation cannot claim work.                                                           |
| Running              | Observe resource use and activity. Separate CPU, RAM, process, transfer and storage limits from total fleet headroom. Protect a busy member from an idle sweep.                                                                                          |
| Sleeping             | Confirm pause, close the running interval and retain the private disk. Recheck access and budget on user wake, status probes that can wake, scheduled pre-wake, queue recovery and reconnect.                                                            |
| Suspended or unknown | Revoke new work, request stop and verify provider state. Quarantine an unreachable allocation. Reconcile orphan machines, holds and disks before replacement. Suppress repeated scheduled retries and show the reason.                                   |
| Offboarded           | Revoke grants, run credentials and device joins immediately. Stop outstanding work safely, export permitted data, enforce retention and verify deletion of disks and snapshots. Never transfer personal sign-ins to an organization owner.               |

### Provider qualification

- Require an independently isolated execution domain per member and organization, persistent encrypted storage, verified deletion, controlled egress, blocked infrastructure endpoints, restricted service credentials and resource ceilings. Prove separation with two unrelated tenants and two members of the same tenant. A Docker label or a directory prefix cannot establish that boundary. See the [sandboxing guidance for untrusted workloads](https://kubernetes.io/docs/concepts/security/multi-tenancy/#sandboxing-containers).
- Measure first start, warm wake, disk persistence after upgrade, real Pi tool use, available network paths, loss of worker connectivity, capacity exhaustion and provider cost while paused. Check supported harness terms separately before advertising personal sign-in on hosted Computers.
- Limit a pilot Computer to its owner by default. Team-shared execution and a dedicated host offering require separate decisions. Limit launch copy to tested capabilities. A working Linux agent proves command and file execution only. Check browser and desktop interaction separately.
- Operate a bounded fleet. Alert on abnormal signup volume, repeated free grants, concurrent jobs, long-running idle machines, excessive egress, runaway Routines and unexpected provider spend. Support independent pauses for signup, provisioning, managed inference and a single abusive tenant.

## Pricing proposal

**Commercial hypothesis for Indonesia, 23 December 2026.** Pilot with manual grants. Validate Personal first. All packages, trial terms, add-ons and credit conversions below are candidates. Keep existing self-hosting available without a Ngertiin Cloud subscription. Customers fund their own infrastructure and accounts there.

### Monthly catalog

| Offer        |            Price in IDR | Included Computer time |   AI credits | Modeled AI budget in USD | Intended use                               |
| ------------ | ----------------------: | ---------------------: | -----------: | -----------------------: | ------------------------------------------ |
| Lite         |                  99,000 |                   30 h |           50 |                     0.50 | Occasional work                            |
| **Personal** |             **149,000** |               **60 h** |      **150** |                 **1.50** | First paid offer for everyday use          |
| Pro          |                 299,000 |                  180 h |          400 |                     4.00 | Frequent Tasks and Routines                |
| Team         | 149,000 per paid member |          60 h per seat | 150 per seat |            1.50 per seat | Organization invoice and pooled allowances |
| Trial        |        0 for seven days |              5 h total |     10 total |               0.10 total | Later, limited acquisition test            |

- Include one on-demand 2 vCPU / 4 GiB Linux Computer with 20 GiB of private persistent storage per eligible member. Offer the same verified core capabilities across paid tiers, including personal account connections, own Computers, Goals, Routine and computer use where qualified. Limit consumption through hours, AI credits, storage, network and concurrency.
- Team pools AI credits and Computer time for paid seats. Enforce member ceilings and keep one private disk per seat. Invite acceptance never adds a paid seat without billing authority. Seat reassignment revokes old access and provisions a fresh allocation for the replacement. Model retained disks separately.
- Count Computer time while the machine is active, including the disclosed idle interval. Explain that 60 hours could cover two hours a day over 30 days. A customer using their own model on a managed Computer still uses Computer time. Provide advance warnings, remaining balance, reset date and a clear action on exhaustion. No surprise overages or fallback billing.
- Trial grants require a verified, eligible account, a recorded prior-grant check and a fleet budget. Proposed clock starts at first authorized provisioning. No automatic paid conversion. Announce expiry, access, export and deletion deadlines before allocation. A five-hour trial with a full seven-day disk costs up to USD 0.5546 in the base usage model when the disk pool is full, before platform overhead, extended retention and extra transfer. Cap abandoned and repeated trials. Never leave a free disk indefinitely.

### Funding and exhaustion

| Condition                    | Customer experience                                                          | Server behavior                                                                                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Managed AI credits run out   | Show the reset date, available top-ups and eligible customer accounts.       | Deny the next managed call. Preserve the Task and any confirmed work. Resume on another payer only after the user selects it.                                                 |
| Computer hours run out       | Show the affected Computer, remaining AI credits and recovery options.       | Block new starts and wakes. Stop safely at the funded deadline. Preserve files and reconcile any unconfirmed work. A personal model account cannot bypass the Computer quota. |
| Customer connects an account | Show the account, Computer and costs that remain before confirming a change. | Preserve unused managed credits. Never consume them as fallback for a customer-funded call.                                                                                   |
| Trial or paid period ends    | Show the last access date, export option and deletion deadline.              | Stop new managed spend at cutoff. Preserve unsettled entries and count retained disks against the operator budget until confirmed deletion.                                   |

### Optional prepaid add-ons

| Offer                                              | Modeled incremental cost in IDR | Proposed retail in IDR |
| -------------------------------------------------- | ------------------------------: | ---------------------: |
| 25 additional Computer hours                       |                           8,075 |                 19,000 |
| 100 additional Computer hours                      |                          32,300 |                 69,000 |
| 100 AI credits                                     |                          19,000 |                 29,000 |
| 500 AI credits                                     |                          95,000 |                139,000 |
| 20 GiB additional disk, one 730-hour month         |                          30,514 |                 49,000 |
| Separate always-on Computer with 20 GiB, 730 hours |                         266,304 |                449,000 |

These figures use full marginal rates beyond included pools. They exclude transaction fees, transfer, maintenance, support, tax and exchange-rate variation. A separate always-on offer would require its own capacity and availability terms, explicitly overriding regular idle pause. Do not debit included hours again. Verify storage resize and downgrade behavior before selling disk. Top-ups require explicit purchase, order of consumption, expiry, refund and cancellation rules. Do not automatically charge a saved payment method on exhaustion.

## Unit economics

### Cost inputs

| Input                | Planning assumption and source                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exchange rate        | Rp19,000 per USD for budgeting. [Bank Indonesia JISDOR](https://www.bi.go.id/en/statistik/informasi-kurs/jisdor/Default.aspx) was Rp18,442 on 23 December 2026. Reconcile actual settlement FX separately.                            |
| Computer             | [InstaBox pricing](https://instabox.sh/docs/account/pricing) at USD 0.004/vCPU-hour and USD 0.00225/GiB-hour. A 2 vCPU / 4 GiB VM costs USD 0.017 or Rp323 per running hour. Runtime is metered by the second.                        |
| Disk and transfer    | USD 0.00011 per additional allocated GiB-hour, running or paused or stopped until deletion. Count allocated `/data` capacity, including inactive users. USD 0.02 per GiB of outbound traffic above the provider pool.                 |
| InstaBox Pro         | USD 20/month, including USD 20 usage, 200 GiB disk and 1 TiB monthly egress. [Limits](https://instabox.sh/docs/account/limits) of 500 machines and 100 concurrent.                                                                    |
| InstaBox Builder     | USD 100/month, including USD 100 usage, 1 TiB disk and 5 TiB monthly egress. Up to 1,000 machines and 200 concurrent.                                                                                                                 |
| Managed AI           | Full [Flash budget](#deepseek-procurement-assumptions) for each included credit. Customer-paid subscriptions and keys are excluded from Ngertiin's model spend.                                                                       |
| Fixed infrastructure | Allocate Rp400,000/month for the shared VPS and Rp100,000 for backup, email and monitoring. These are budget assumptions. Check actual invoices and capacity before relying on them.                                                  |
| Payment processing   | Budget 5% of receipts. [Midtrans](https://midtrans.com/id/biaya) notes different rates for digital products. Verify actual merchant eligibility, payment mix, fixed fees, fee taxes, refund costs and tax-inclusive retail treatment. |
| Risk reserve         | Earmark 5% of receipts for FX movement, abuse, refunds and other surprises. Distinguish retained cash from an expense paid to a vendor.                                                                                               |

Use **one shared supplier plan per provider workspace**. The monthly fee includes usage credit. Charging the minimum again on top of all metered usage would double count it. A paid Ngertiin Pro customer does not require an individual InstaBox Pro subscription.

### Reproducible monthly forecast

Let `L`, `P`, `R` and `T` count paid Lite, Personal, Pro and Team seats. Assume one machine per seat exists all month, actual supplier hours match included hours, every AI allowance is used, no trials, no overages, no provisioning overhead and no transfer or start surcharges. Keep more precision than the displayed USD figures and round at the aggregate rupiah amount.

```text
N = L + P + R + T
revenue_IDR = 99000*L + 149000*(P+T) + 299000*R
hours = 30*L + 60*(P+T) + 180*R
ai_USD = 0.50*L + 1.50*(P+T) + 4.00*R

For each eligible supplier plan (minimum, disk_GiB, egress_GiB)
    compute_USD = 0.017 * hours
    disk_USD = max(0, 20*N - disk_GiB) * 730 * 0.00011
    transfer_USD = max(0, outbound_GiB - egress_GiB) * 0.02
    supplier_USD = max(minimum, compute_USD + disk_USD + transfer_USD)

provider_IDR = round(19000 * supplier_USD)
ai_IDR = round(19000 * ai_USD)
payment_IDR = round(0.05 * revenue_IDR)
reserve_IDR = round(0.05 * revenue_IDR)
remaining_IDR = revenue_IDR - provider_IDR - ai_IDR - payment_IDR - reserve_IDR - 500000
remaining_share = remaining_IDR / revenue_IDR   (positive revenue only)
```

For scenarios, compare eligible supplier plans and select the lower forecast. In production use the subscribed plan and actual calendar seconds. Integrate excess disk capacity over intervals as machines are added, resized or removed. Include trial disks, cancellation grace, failed starts, pre-wake, transfer and supplier adjustments. Keep extra starts blocked unless separately budgeted. Track actual invoices alongside forecasts.

### Where one Personal payment goes

For 20 Personal customers at full allowance, 1,200 VM-hours cost USD 20.40. The fleet holds 400 GiB, of which 200 GiB exceeds the Pro pool. Excess disk costs USD 16.06. The Pro invoice estimate is USD 36.46, or Rp692,740, averaging USD 1.823 per customer. Allocate that shared cost as follows for this cohort.

| Destination                  | Per payment in IDR |     Share | Monthly total in IDR |
| ---------------------------- | -----------------: | --------: | -------------------: |
| InstaBox CPU and memory      |             19,380 |     13.0% |              387,600 |
| InstaBox excess disk         |             15,257 |     10.2% |              305,140 |
| DeepSeek Flash               |             28,500 |     19.1% |              570,000 |
| Shared VPS allocation        |             20,000 |     13.4% |              400,000 |
| Backup, email and monitoring |              5,000 |      3.4% |              100,000 |
| Payment processing budget    |              7,450 |      5.0% |              149,000 |
| Internal risk reserve        |              7,450 |      5.0% |              149,000 |
| **Remaining for Ngertiin**   |         **45,963** | **30.8%** |          **919,260** |
| **Total**                    |        **149,000** |  **100%** |        **2,980,000** |

Shares are rounded independently. The processor settles customer payments. Ngertiin pays suppliers under separate accounts and reconciles the actual charges. The allocation is a planning view. No automatic percentage split is sent to vendors. The remainder still needs to cover payroll, marketing, support and taxes. Report actual profit separately.

One optional bootstrap budget for the Rp45,963 remainder allocates 45% to product and team (Rp20,683), 20% to acquisition (Rp9,193), 15% to infrastructure improvements (Rp6,894) and 20% to retained cash (Rp9,193). Revisit after actual tax and operating obligations are known.

### Scale and sensitivity

| Personal customers |  Gross IDR | Supplier plan | Supplier cost USD | Remaining IDR | Remaining share |
| -----------------: | ---------: | ------------- | ----------------: | ------------: | --------------: |
|                  5 |    745,000 | Pro           |             20.00 |      -352,000 |          -47.2% |
|                  9 |  1,341,000 | Pro           |             20.00 |        70,400 |            5.2% |
|                 10 |  1,490,000 | Pro           |             20.00 |       176,000 |           11.8% |
|                 20 |  2,980,000 | Pro           |             36.46 |       919,260 |           30.8% |
|                 50 |  7,450,000 | Builder       |            100.00 |     2,880,000 |           38.7% |
|                100 | 14,900,000 | Builder       |          180.3728 |     6,632,917 |           44.5% |

- **Break-even for modeled costs.** Nine Personal customers cover the modeled costs and reserve. If Ngertiin carries the full [Hostinger KVM 8](https://www.hostinger.com/id/hosting-vps) public 24-month renewal equivalent of Rp853,900/month plus Rp100,000 operations, the threshold rises to 13 and the 20-customer remainder falls to 15.6%. Confirm the actual hosting agreement.
- **Utilization.** At 20 Personal customers and 50% consumption of both hours and AI, disks stay constant. The remainder rises to Rp1,398,060 (46.9%). If all 20 machines run for 730 hours, InstaBox Pro alone would cost USD 264.26 before other charges. Treat unexplained idle time as an operational alert.
- **Plan selection.** Under the full-use Personal assumptions, Builder first beats Pro at 45 seats. At 44, Pro costs USD 99.484. At 45, Pro costs USD 102.11 versus Builder's USD 100. Recalculate with actual fleet mix, concurrency and retention before changing supplier plans.
- **Pricing test.** At 20 identical paid seats, full consumption leaves Rp29,653 per Lite seat (30.0%), Rp45,963 per Personal seat (30.8%) or Rp94,703 per Pro seat (31.7%). Use roughly 30% at full usage and 45–55% at lighter usage as targets to investigate. Trial subsidies, support and platform overhead can lower these estimates. Reprice or adjust future quotas if measured costs miss the target.

### Supplier reconciliation

Compare [per-machine usage](https://instabox.sh/docs/use-cases/multi-tenant-compute) from `GET /v1/usage/machines`, including deleted machines and all pages, to the allocation ledger. Those rows show list costs before shared allowances. Reconcile workspace totals with [billing and usage](https://instabox.sh/docs/account/billing) at `GET /v1/usage`, the supplier invoice and the UTC `ratedUntil` watermark. Data may lag by an hour. Track the difference as unreported until covered. Enforce live limits using local holds and activity, then reconcile. Keep supplier minimums and pool discounts separate from customer balances. A workspace cost correction must never mint a second grant or retroactively change a customer's tariff.

## Operator back office

Build `apps/admin` around a searchable customer detail page. Open a workspace from a user, invoice, Computer or safe request reference. Keep the selected organization visible on every write. Show what happened, what it cost, which restriction applied and what action is available. Customer administrators continue to use the workspace's own Settings.

| Area             | First useful view                                                                                             | Controlled actions                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview         | Signups, first successful Bot runs, active teams, failed starts, pending settlements, spend and capacity      | Filter by time and affected team, open the relevant queue                                                                                    |
| Customers        | Verified account, memberships, account and team status, plan, recent failures and limits                      | Restrict or restore one team or user with explicit scope, cause and expiry. Use a separate recovery procedure for identity changes.          |
| AI and usage     | Managed model health, token breakdown, holds, posted debits and remaining balance by team and member          | Issue or reverse capped manual grants, set spend limits, disable a model and rotate the server-side key reference through the secret manager |
| Computers        | Owner, team, generation, last activity, idle deadline, disk, pending stops, orphan status and fleet headroom  | Request pause, resume within quota, quarantine or drain a worker. Show pending versus confirmed states.                                      |
| Activity         | Run state, trigger type, duration, safe error category, retries and correlated usage events                   | Investigate incidents, record a support reason and escalate. Prevent replay of uncertain external effects.                                   |
| Finance          | Receipts, disputes, holds, supplier price versus billed cost, unassigned spend and reconciliation differences | Review corrections and refunds, reconcile a payment and inspect linked ledger entries                                                        |
| System and audit | Operator roles, plan versions, service switches, action history and refused requests                          | Manage access, stage future plan changes and disable individual services                                                                     |

The AI detail view distinguishes token counts, customer credits and provider cost. For access tokens and API keys, show only ownership, status, expiry and last use. Operators with the appropriate capability can revoke an issued session or request key rotation without retrieving the secret value.

Give Finance a monthly view by SKU and supplier workspace. Show active seats, stored machines, paid versus trial hours, AI usage, unused minimum, retained disk, transfer, actual FX and fees. Label estimates and display the reporting watermark. Compare the [Personal example](#where-one-personal-payment-goes) to actual spend without exposing private activity. Show Infrastructure the age of pending stops, machines with no matching allocation, last confirmed disk sync and spend-cap headroom. Alert before authorizing more work than the remaining budget can cover.

### Operator permissions

1. Start with a separate authenticated operator session, MFA and explicit capabilities. Restrict the operator host and API. A customer administrator or invitee in a normal workspace cannot become an operator. Remove reliance on the five-minute membership cache for sensitive operations and deny revoked sessions promptly.
2. Start read-only. Support can see safe account and operational metadata. Finance can review billing and issue bounded adjustments. Infrastructure can manage machine state without shell access. Platform administrators can manage operator roles and emergency controls. Enforce this matrix server-side for every endpoint, including exports.
3. Audit the existing [conversation and rewake routes](../apps/server/src/routes/admin/agent.ts), [directory mutations](../apps/server/src/routes/admin/directory.ts) and [FinOps drill-downs](../apps/server/src/routes/admin/finops.ts). Disable raw conversation, event payload, impersonation and rerun access in the Cloud pilot. Redact titles, arguments, paths, secrets and message fragments from summaries, search, logs and exports. Restrict or disable existing deletion and MFA reset routes until separately authorized.
4. For each mutation show the target and impact, require a reason, verify current authority, use an idempotency key and append a durable audit record. Request fresh verification for high-impact changes. Prevent an operator from granting themselves additional permissions or credits. A billing correction must explain and reference the original entry.

**Support acceptance case.** A customer says a Routine stopped. Support sees the team, Computer state, timestamp and credit refusal. Finance can inspect the hold and correct an erroneous debit once. The customer can explicitly resume eligible work. Nobody needs to read a prompt, open a terminal or replay a payment.

## Delivery sequence

Each item is a reviewable work unit. Keep the ID stable. Mark it complete only after the stated behavior is observed at the relevant level. Record the revision, environment, result and any remaining gap next to the item. Keep customer data and raw provider payloads out of this file.

| Workstream                                                | Deliverable                                                 | Start when                                                 |
| --------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| [CLOUD-1](#cloud-1--foundation-and-tenant-isolation)      | A shared server that keeps tenant data and credits separate | Confirm D1 before choosing the billing schema              |
| [CLOUD-2](#cloud-2--operator-back-office)                 | An operator can enroll and support a pilot workspace        | Tenant access rules exist. Enable writes after accounting. |
| [CLOUD-3](#cloud-3--managed-ai)                           | A real managed Bot run with a reconciled credit debit       | Manual grants and an isolated test Computer are available  |
| [CLOUD-4](#cloud-4--managed-compute-and-zero-setup-pilot) | A browser-only first run and a persistent private Computer  | Qualify InstaBox during CLOUD-1. Integrate after CLOUD-3.  |
| [CLOUD-5](#cloud-5--commercialization)                    | A controlled paid launch with customer billing and support  | Pilot costs and payment responsibilities are understood    |

### CLOUD-1 — Foundation and tenant isolation

**Start here.** Use disposable data in an isolated environment. No payment processor, model key or paid worker is needed.

- [ ] **CLOUD-1.1 Deployment policy.** Add explicit Cloud activation, startup validation, service switches and a safe capability response. Exercise all three deployment profiles against the same build. Verify the old installer and existing multi-org configuration still work without Cloud secrets.
- [ ] **CLOUD-1.2 Scope inventory.** Trace each customer-facing route, worker, queue, cache, stream and file path to its owner and membership check. Fix missing scope before sharing infrastructure. Include unaffiliated personal records and a user who belongs to both teams.
- [ ] **CLOUD-1.3 Entitlements.** Create the versioned pilot assignment, manual funding source and effective access decision. Keep authorization independent of account login. Resolve private seat ownership and pooled limits separately. Cover expiry, member removal, suspension and missing state.
- [ ] **CLOUD-1.4 Accounting foundation.** Implement atomic holds, settlement, reversal, usage intervals, reconciliation and audit. Verify a crash cannot leave a posted debit with an unreleased hold. Run the worked example under concurrency, duplicate delivery, restart and a period change.
- [ ] **CLOUD-1.5 Cloud staging.** Assemble the Cloud deployment profile with private routing, isolated credentials, backup ownership and service health. Inventory legacy billing integrations and deny unsafe operator routes before exposing the environment.

**Exit.** The deployment and tenant access checks in V1 and V2 pass for all resources enabled at this stage. A manual credit granted to A changes neither B's balance nor its permissions. Single-org behavior is unchanged.

### CLOUD-2 — Operator back office

Depends on CLOUD-1.1–CLOUD-1.3 for reads and CLOUD-1.4–CLOUD-1.5 for privileged actions.

- [ ] **CLOUD-2.1 Operator access.** Implement explicit roles, session revocation, MFA and audit. Verify direct calls from an ordinary team admin, a revoked operator and an operator with the wrong role are refused.
- [ ] **CLOUD-2.2 Read-only app.** Ship operator login, overview, customer search, organization detail, activity and usage. Use safe directory and FinOps responses. Label provider lag and separate forecast cost from settled charges. Distinguish unknown cost from zero usage.
- [ ] **CLOUD-2.3 Controlled actions.** Add pilot assignment, manual credits, usage limits and scoped suspension. Verify repeat submission, stale data, failed operations and audit history. Wire AI, Computer and payment controls only when the corresponding service exists.

**Exit.** An operator enrolls a pilot team and explains its allowance through the UI. Support cannot change balances or retrieve conversations through any route.

### CLOUD-3 — Managed AI

Depends on CLOUD-1 and manual grants from CLOUD-2. Use an operator-provisioned, qualified private test Computer. CLOUD-4.1 can run before this stage. Keep external enrollment off.

- [ ] **CLOUD-3.1 Catalog and binding.** Confirm Flash, the per-request rate version and the pilot credit conversion under D3. Implement platform credential resolution, scoped access and an explicit Ngertiin AI offer alongside eligible existing accounts. Verify no customer role can alter upstream configuration. Check existing org keys and personal subscriptions.
- [ ] **CLOUD-3.2 Proxy and settlement.** Enforce request limits and reserve before forwarding. Exercise one live streaming turn with a tool and follow-up, then a Routine. Tie provider usage to posted credits and the operator view. Verify cancellation, missing final usage, revocation, restart and a denied overspend.
- [ ] **CLOUD-3.3 Customer usage.** Show selected payer, remaining credits, pending charges, reset date and recovery actions. Test low balance and exhaustion in the web and desktop clients. Check Chief introductions, explicit account moves, revoked grants and inherited choices on child Tasks.

**Exit.** A member without a personal harness completes work on a test Computer. Every billable call is settled once or visibly pending. The platform API key stays outside the runtime and client.

### CLOUD-4 — Managed compute and zero-setup pilot

Qualification can start after CLOUD-1.2 in an isolated provider environment. The integrated pilot requires CLOUD-2 and CLOUD-3. Resolve D4–D6 before external enrollment.

- [ ] **CLOUD-4.1 Worker qualification.** Validate the [InstaBox integration](#instabox-integration) with a disposable account and capped spending. A free machine can test basic join. Verify the paid 2 vCPU / 4 GiB size, actual locations, latency, isolation, idle policy, disk persistence, provider billing and deletion on the intended plan. Qualify a second provider only if needed.
- [ ] **CLOUD-4.2 Computer lifecycle.** Persist unique claims, reserve team and fleet capacity, bind provider and generation, handle join, idle pause and all wake paths, then offboard. Exercise two Bots on one machine, overlapping Routines, a lost order acknowledgement, stale join, provider outage, failed stop and an orphan.
- [ ] **CLOUD-4.3 First request.** Integrate [first managed start](#first-managed-start) with first Bot creation, the Home introduction and the Task composer. Complete the CSV pilot below in a clean browser account. Repeat after profile-only onboarding. Refresh during provisioning, wake after sleep and continue from Tauri. Confirm a single initial request per action and no duplicated Computer.
- [ ] **CLOUD-4.4 Fleet operations.** Reconcile per-machine history and workspace totals against the internal ledger. Add budget alarms, abuse controls, quarantine and audited pause. Restore to an isolated destination, verify the prior generation cannot act, then confirm disk and snapshot cleanup.

**Pilot exercise.** Give a verified workspace a bounded grant. A member without a harness starts their private Chief and asks for a report from an uploaded CSV. Verify a downloadable file, a revision after idle pause and a scheduled follow-up with the laptop asleep. A second member and an unrelated organization cannot access the member's Computer, report or private sign-ins. Support explains usage and failures without opening the conversation.

**Exit.** Invite a capped cohort after verification. Record time to first useful result, first Task success, boot and wake percentiles from Indonesia, false idle pauses, abandoned disks, pending settlements, cost per seat, successful Task cost and incidents. Revisit price, size and limits with those observations.

### CLOUD-5 — Commercialization

Use pilot measurements and D5–D7 to start integration. Reproduce the forecast with actual rates, paid accounts, trials and retained disks. Resolve D8 before a paid launch. Keep public checkout disabled until reconciliation and recovery are demonstrated.

- [ ] **CLOUD-5.1 Payment authority.** Confirm reuse or replacement of the external Box billing service. Verify webhook authenticity and environment before ingestion. Implement customer mapping, durable payment ingestion, idempotent fulfillment, retries and daily reconciliation. Shadow-check existing subscriptions before cutover.
- [ ] **CLOUD-5.2 Customer billing.** Start with one approved offer, provisionally Personal in IDR. Ship checkout, portal, invoices, renewal, failed payment, cancellation and refund handling. Add top-ups only after the purchased-credit rules are approved. Test incorrect currencies, duplicate events, out-of-order updates and delayed payment confirmations.
- [ ] **CLOUD-5.3 Operational readiness.** Confirm pricing, supplier and merchant terms, notices, retention, export, account deletion, support owners, alarms and rollback. Measure reserve and contribution after actual provider charges. Verify operator and customer access after downgrade or cancellation.
- [ ] **CLOUD-5.4 Controlled paid launch.** Run processor sandbox scenarios first. Separately verify an explicitly authorized live purchase and reversal with matching receipt, credits and provider records. Enable a limited cohort, inspect cost and failure signals, then decide whether to open registration.

**Exit.** A paying customer can start from an empty account, complete real work, inspect usage, change or cancel the plan and obtain support. Finance can reconcile the same lifecycle from payment through consumption and refund.

## Verification and rollout

Use two disposable organizations A and B, distinct administrators, two members in A, one member belonging to both, a removed member, an operator per role and a user with no operator access. Exercise the real API and persistence boundary. For UI changes use the running browser and supported Tauri client. A simulated provider can verify failure handling. Record live provider, worker, payment and deployment results separately.

| ID  | Scenario                                                                                                 | Passing observation                                                                                                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V1  | Upgrade single-org and existing multi-org installations                                                  | Existing accounts, grants, sign-ins, workspaces and selected billing paths survive. No unrequested Cloud provisioning, billing requests or plan prompts.                             |
| V2  | Swap teams or revoke membership while queued, connected or downloading                                   | Other-tenant resources remain inaccessible across reads, writes, events, files, jobs and caches. Revoked access cannot start a new charge.                                           |
| V3  | Switch roles and call protected operator paths directly                                                  | Denied operations stay denied outside the UI. No transcript, sensitive event payload, terminal or secret appears in support views. Successful mutations have a matching audit entry. |
| V4  | Double-send, cancel mid-stream, restart, lose final usage and retry settlement                           | No duplicate debit or repeated external effect. Unknown outcomes enter reconciliation. A denied model call cannot select a different payer.                                          |
| V5  | Run the CSV pilot, attempt shared placement and schedule a Routine                                       | Reject a private placement for another actor. Allow authorized shared work only with a valid org connection and shared Computer. Wake the correct private disk for owner work.       |
| V6  | Exhaust compute, disconnect a worker, suspend a tenant and remove a member                               | No extra machine or unaccounted start. Confirmed stop closes usage. Other tenants continue. Private disk retention and deletion follow policy.                                       |
| V7  | Replay checkout events, downgrade, expire, refund and restore billing state                              | Each period or purchase is credited once. Balances rebuild from entries. Invoices and refunds match the processor.                                                                   |
| V8  | Restore application data and a Computer, then roll back a release                                        | No stale access, duplicated run, charge or provisioned machine. Reconcile current processor and worker state before resuming jobs.                                                   |
| V9  | Defer setup, open the picker, reconnect, change Chief revision, then explicitly start                    | Profile-only and stale requests spend nothing. Explicit managed start selects one private runtime. No hidden fallback to team AI, a subscription or local Docker.                    |
| V10 | Observe paid idle, overlapping Bots, silent tools, pre-wake, lost heartbeat and period rollover          | One wall clock per machine. Platform exclusions, canceled schedules, unresolved stops and retained storage remain traceable. A quota cannot be exceeded by concurrent wakes.         |
| V11 | Replay cost fixtures with duplicate readings, deleted machines, pooled disk and delayed supplier reports | Reproduce the 20-seat split, 44/45-seat plan crossover and 100-seat total. Explain differences between list cost, actual invoice, credits and payments.                              |

**Release boundaries.** Use V1–V4 during internal development. Require V1–V6, V8–V10 and the cost fixtures in V11 for the hosted pilot. Add V7, live supplier reconciliation in V11 and the authorized live payment check for paid availability. For public registration, confirm abuse controls and agreed service limits under representative load. A successful pilot establishes only the tested provider, observed locations, Computer type and scale.

**Stop and recovery.** On cross-tenant exposure, unexplained debits, uncontrolled provisioning or lost accounting, disable the affected capability and pause rollout. Keep cleanup, reconciliation, cancellation and permitted support running. Capture safe operation references. Drain or quarantine affected workers, reconcile pending requests and reverse incorrect debits. Restore the previous compatible image or verified backups in isolation. Never roll a financial ledger back over newer payment events. Resume with a small cohort after repeating the affected cases.

## Decision register

All entries are open. Record the selected option, date, owner and evidence when decided. A default below is a starting proposal.

| ID  | Decide before               | Proposed starting point                                                                            | Evidence needed                                                                                                                              |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | CLOUD-1 schema              | One tenant and payer per team, including a solo workspace                                          | Confirm whether any initial customer needs consolidated billing for multiple organizations.                                                  |
| D2  | CLOUD-2 operator rollout    | Private operator app with metadata-only support and separate Finance and Infrastructure privileges | Identify authorized operators, recovery procedure and exceptional access policy.                                                             |
| D3  | CLOUD-3 live model use      | DeepSeek Flash through Pi and a fixed proxy destination                                            | Verify current terms, data handling, model behavior, rate schedule, output caps, key rotation and reporting.                                 |
| D4  | CLOUD-4.2 integration       | InstaBox, one private 2 vCPU / 4 GiB Computer per member per team, 20 GiB disk                     | Confirm custody, provider terms, isolation, lifecycle, egress controls, measured billing and deletion in CLOUD-4.1.                          |
| D5  | External pilot              | Invitation-only cohort with capped manual grants and no automatic charges                          | Select cohort size, spend ceiling, reset period, incident owner, abuse thresholds and acceptable startup time.                               |
| D6  | External pilot              | Approved processing locations, explicit retention and export windows                               | Confirm actual placement despite no region selector, processing notice, backup retention, deletion and support obligations.                  |
| D7  | CLOUD-5 payment integration | One processor, IDR, hosted checkout and Personal first                                             | Check existing Box billing ownership, merchant eligibility, settlement, tax and invoice needs, refund and dispute support.                   |
| D8  | Paid launch                 | Validate Rp149,000, 60 hours and 150 credits first. Defer automatic overage.                       | Use pilot costs to decide prices, margin, plan limits, bucket order and expiry, proration, grace, pending usage resolution and refund rules. |

Defer dedicated enterprise deployments, multi-region failover, a public model marketplace, multi-organization invoicing and automatic usage overages until a customer need and operating budget justify them.
