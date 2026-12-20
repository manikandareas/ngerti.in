# Ngertiin Cloud implementation plan

**Status — proposed, 20 December 2026.** Repository baseline `e6255b27c396` with local work in progress. All 19 Cloud delivery items are open. The current development priority remains the single-organization product. This plan records the requested outcome and a proposed sequence for later development. The scope of this revision is planning only.

**Outcome.** A customer signs up in a browser, opens a workspace and asks a Bot to do real work. Ngertiin hosts the application, provides a private Cloud Computer and pays the model provider from a managed account. The customer can start without installing software, entering an API key or signing into a harness. They can connect their own Computer and provider later.

**First implementation step.** Start with [Cloud activation and tenant isolation](#cloud-1--foundation-and-tenant-isolation). Run the same build with single-org, existing multi-org and explicitly enabled Cloud settings. Only the third should offer a managed allowance.

**First usable pilot.** An operator gives a verified workspace a capped allowance. A new member asks a Bot to turn an uploaded CSV into a short report. The first send starts one private Computer and returns a downloadable file. The member comes back after idle stop, revises the report and sees the remaining allowance. An operator can explain the AI debit, compute time and any failure without reading the conversation. A second organization cannot see or spend any of the first one's resources.

| Start here                                                        | Question answered                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Scope and decisions](#scope-and-decisions)                       | What was requested, what exists and what needs a decision?          |
| [Application and deployment](#application-and-deployment)         | Which app, module and deployment owns each responsibility?          |
| [Customer journey](#customer-journey)                             | What does a customer experience from signup through cancellation?   |
| [Data and access](#data-and-access)                               | How do identity, tenant scope, grants and paid access fit together? |
| [Metering and billing](#metering-and-billing)                     | Who pays, how much and how do we recover from failures?             |
| [Managed AI](#managed-ai) and [Cloud Computers](#cloud-computers) | How does the first Bot work with no customer setup?                 |
| [Operator back office](#operator-back-office)                     | What can operators see and do?                                      |
| [Delivery sequence](#delivery-sequence)                           | Which changes come first and how do we know each one works?         |
| [Verification and rollout](#verification-and-rollout)             | What evidence permits a pilot or paid release?                      |
| [Decision register](#decision-register)                           | Which choices are still open and when do they matter?               |

## Scope and decisions

| Status                       | Direction                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Requested                    | Keep single-org development moving. Plan a commercial, hosted multi-tenant offering focused on ease of use. Include hosting, managed Computers, billing, a default AI option using a provider key such as DeepSeek, and an internal panel for users, tokens, cloud resources and activity. |
| Existing product constraints | Preserve verified accounts, membership checks, private data boundaries, explicit Computer and provider choices, per-use approval for saved website credentials, and one durable application lifecycle for interactive and scheduled work.                                                  |
| Recommended                  | Ship one product in self-hosted and Cloud deployments. Use the current organization (`teamId`) as the tenant and payer. Keep the shared backend and workspace, add an operator app, and isolate agent execution from application infrastructure.                                           |
| Recommended pilot            | Start by invitation with manual grants, one managed model, one Computer size and hard spending limits. Exercise the actual provider and runtime before taking payments.                                                                                                                    |
| Open                         | Confirm the pilot cohort, compute provider and isolation, model, plan limits, retail prices, payment processor, currencies, retention, region and support rules in the [decision register](#decision-register).                                                                            |

The [VPS plan](vps-runtime-and-device-bridge.md#later--saas-multi_tenant) anticipated customer-supplied Computers first with managed capacity as an add-on. For Cloud, this plan proposes including a bounded first run with managed compute and AI. The existing self-hosted defaults and the historical VPS acceptance record remain intact.

### Current implementation to reuse

These are source observations. Recheck them at implementation time, especially the routes under active development. They do not establish Cloud readiness.

| Area       | Existing implementation                                                                                                                                                                                                                                                                                        | Work remaining                                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment | [Instance mode](../apps/server/src/config/platform.ts) defaults to `multi_tenant`. [Single-org policy](../apps/server/src/lib/instance/policy.ts) restricts signup and organization creation. The [production profile](../deploy/production/README.md) supports the single-org installer.                      | Explicitly opt in to managed services. Existing multi-org deployments must never acquire platform costs on upgrade.                          |
| Identity   | [Team documents](../apps/server/src/lib/identity/shared.ts) store membership, owner and optional Box limits. `summarizeBilling()` returns full access for compatibility.                                                                                                                                       | Resolve paid access independently. Preserve old clients without using their billing summary as authorization.                                |
| AI         | [Provider access](../apps/server/src/lib/agent/providers/access.ts), [dispatch](../apps/server/src/lib/agent/providers/turn-dispatch.ts) and [Pi session setup](../apps/runtime/image/pi-session.mjs) support per-run proxy tokens and OpenAI-compatible org keys.                                             | Add a platform-owned credential binding with server-controlled destinations, a restricted model catalog and per-request authorization.       |
| Usage      | [Proxy usage](../apps/server/src/lib/agent/providers/llm-proxy-usage.ts) can report zero cost when `usage.cost_usd` is absent. [Proxy writes](../apps/server/src/routes/internal-llm-proxy.ts) are asynchronous. [FinOps](../apps/server/src/lib/agent/finops-fold.ts) estimates cost and flags missing rates. | Build durable, idempotent accounting for managed requests. Keep analytical estimates separate from posted charges.                           |
| Computers  | [Docker](../apps/server/src/lib/agent/devices/box-docker.ts) checks host capacity. [Instabox](../apps/server/src/lib/agent/devices/box-instabox-limit.ts) checks team vCPUs. [Wake](../apps/server/src/lib/agent/devices/box-wake.ts) follows different paths.                                                 | Put one managed capacity decision ahead of all create, resume and automatic wake paths. Keep provider-specific safety checks.                |
| Payments   | [Box billing](../apps/server/src/routes/teams/box-billing.ts) calls an external service for checkout, portal and subscription. [Billing UI](../apps/web/src/views/settings/BillingSection.tsx) is tied to Box usage.                                                                                           | Verify the existing service contract and active customers before choosing an adapter. Add plans, credits, payment events and reconciliation. |
| Operators  | [Admin routes](../apps/server/src/routes/admin.ts) expose overview, directory, FinOps and support operations. [Authorization](../apps/server/src/routes/admin/auth.ts) uses membership in a configured team with a five-minute cache.                                                                          | Define operator capabilities and restrict existing endpoints before deploying the new UI.                                                    |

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

| Profile                          | Activation                                              | Behavior                                                                                                                                |
| -------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Self-hosted, single organization | `single_org`                                            | Existing setup, org runtime, personal Computers, optional Docker Computers and customer credentials. Preserve current operator choices. |
| Existing multi-organization      | `multi_tenant` without Cloud opt-in                     | Preserve existing capabilities and any explicitly configured integrations. No new plans, automatic grants or platform model calls.      |
| Ngertiin Cloud                   | `multi_tenant` plus proposed `NGERTIIN_CLOUD_ENABLED=1` | Load Cloud policies. Expose managed features only to eligible organizations. Enable pilot grants and paid checkout independently.       |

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
       Billing adapter    DeepSeek      Isolated worker pool
              |                             |
       Payment processor                Private Computer
                                        per (team, member)
```

Use a shared application deployment for customer workspaces. Keep the admin entry point private and restrict access to its API at both ingress and server. Run agent workloads outside the application host. A private Computer connects through the existing authenticated transport. It receives narrowly scoped run capabilities and has no direct access to application databases, payment credentials, host management APIs or platform provider keys.

Start with one backend replica while [turn leases](../apps/server/src/lib/agent/providers/turn-lease.ts) and [Computer creation guards](../apps/server/src/routes/agent/routes-devices-box.ts) are process-local. Make credit and resource reservations durable from the first pilot. Before multiple replicas, move active admission locks and lease renewal to shared storage, fence stale workers, test reconnect routing and prove recovery across two backends. Adding replicas alone does not meet this requirement.

## Customer journey

1. **Join or create.** Verify the account. Respect existing invitations and organization selection. A solo customer can start with a one-member workspace. Never create a second paying workspace when accepting an invitation.
2. **Choose a starting point.** For eligible new users, offer **Start with Ngertiin AI** with the included allowance, model owner, processing notice and Computer choice visible. Keep **Use my own setup** available. Preserve every existing Bot's binding. Declining managed AI creates no paid resource.
3. **Send the first request.** On the first explicit send, check access, AI allowance and compute capacity. Persist the request once, prepare the member's Computer and show progress. Do not allocate a machine for an abandoned signup, picker preview or page refresh.
4. **Return to work.** Reconnect to the same queued request or running Task after refresh. Show the result, files and the selected Computer. Stop when idle and reuse the same disk on wake. Display an actionable state if provisioning fails.
5. **Manage usage.** Show remaining AI credits, included compute and storage, reset date and any pending usage in Plan & usage. Members see their own usage and permitted shared totals. Organization administrators see the team's limits, invoices and purchase controls.
6. **Change setup deliberately.** Allow the customer to attach a personal harness or Computer. Show which costs remain before changing a binding. Preserve the existing session or follow the supported session transition for a provider change. No automatic fallback on quota, outage or sign-out.
7. **Downgrade or leave.** Show the effective date and data retention window. Preserve permitted history, export and billing access. Stop future managed work at the cutoff, reconcile outstanding work and erase data only under the agreed retention policy.

Integrate with [onboarding](../apps/web/src/views/onboarding/OnboardingFlow.tsx), [Computer setup](../apps/web/src/views/onboarding/setup/LocalAgentsStep.tsx), [Settings](../apps/web/src/views/SettingsPage.tsx) and the [workspace device API](../apps/web/src/workspace-machines.ts). Keep infrastructure terms out of the first-run screen. In Paper and Ink, check loading, unavailable capacity, idle wake, low balance and exhausted balance with both small and large workspaces.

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
| Managed Computer allocation | Team, member, device, provider resource ID, generation, current state, lease, disk and capacity                                 | One live personal allocation per team and member in the pilot. Retain retired generations for reconciliation.                    |
| Payment event inbox         | Processor, environment, unique event ID, received time, processing state, resource revision                                     | Durable deduplication before acknowledging delivery. Business keys prevent two distinct events from crediting one invoice twice. |
| Operator audit              | Operator, capability, action, target, reason, request ID, safe change summary, outcome and time                                 | Append-only. Link sensitive actions to the relevant adjustment, incident or support case.                                        |

### Admission and API changes

1. Authenticate and authorize the operation under today's team, Bot, provider and Computer rules. A paid plan grants no extra access to another person's data or device.
2. Resolve which resources Ngertiin pays for. Check the applicable entitlements, credit availability, member and team limits, abuse controls and service health. Return a stable reason with the allowed next action.
3. Reserve scarce resources atomically before the external operation. Use durable operation IDs across queue retries. Recheck current grants and suspensions before dispatch, each managed model call and every Computer wake. Never charge a rejected request.
4. Reconcile the actual outcome on success, cancellation, disconnect and restart. Keep cancellation, confirmed stop and unknown outcome distinct. A paused paid feature must still allow cancellation and cleanup.

Proposed contract changes, subject to review before coding, follow.

| Surface           | Proposed contract                                                                                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace         | Add a team-scoped Cloud capability and usage summary, including selected funding source, allowance, held amount, next reset, active allocations and permitted actions. Return safe member and administrator views.                                                     |
| Billing           | Add team-admin checkout and portal operations with server-approved plan IDs, plus read-only invoice status. Preserve existing Box routes where required by older clients. Keep processor callbacks outside user and operator sessions.                                 |
| Managed resources | Reuse the provider picker and Computer lifecycle APIs. A repeated first send returns the existing operation and its state. Hide raw provider keys, billing system identifiers and control-plane addresses.                                                             |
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

Start managed AI on approved Cloud Computers. Validate narrowly scoped proxy access before allowing it on customer-controlled machines. Keep separately funded external Computers distinct from platform-funded capacity. A shared Bot and its Tasks retain the selected provider and payer when a teammate speaks. Automated work uses the same binding and limits. Reject an unavailable binding and explain how to restore access.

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

- Record provider-side running intervals per allocation generation. Track vCPU-seconds, memory size, disk byte-hours, startup latency, egress and failed provisioning separately. Reconcile with worker inventory on restart and periodically. The [Box chart samples](../apps/server/src/lib/agent/devices/box-usage-history.ts) remain useful for visualization.
- Proposed pilot policy counts ready-to-confirmed-stop time against the included allowance, with a documented idle grace. Treat boot failures, platform maintenance and speculative warm-up as internal cost. A stopped Computer retains disk usage. Define the treatment of idle time and scheduled pre-wake before selling plans.
- Reserve concurrency and the next bounded usage interval before start. Recheck long-running jobs before extending the interval. Enforce a stop deadline at the worker when renewals fail. Preserve files and explain any interrupted Task. Do not infer a successful stop from a lost heartbeat.
- Show cost per active team and successful Task. Compute contribution from recognized subscription and usage revenue less model, compute, storage, network and payment costs. Track idle cost, failed starts and uncollectible usage. Measure typical and high-use cohorts before selecting prices.

### Subscription lifecycle

Start the pilot with an explicit manual plan and no automatic renewals. A later catalog may offer **Free**, **Pro** and **Team** with included usage and optional prepaid top-ups. Keep allowances configurable by version. No unlimited usage, automatic overage charge or production price is assumed.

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

**Proposed pilot path.** The customer selects Ngertiin AI. The Bot runs Pi on the allocated Computer. Pi uses the per-run proxy and the server calls a single approved DeepSeek model. The customer sees the provider, model and credit source in details. The model identity and tariff are versioned independently from the display name.

- **Ownership.** Extend [provider types](../apps/server/src/lib/agent/providers/types.ts) with an explicit platform-managed backing or a separate managed binding resolved by the same dispatch service. Keep the team grant and platform credential separate. Existing organization admins can manage ordinary org connections. Close every edit, archive, endpoint override, model override and secret-export path for the platform binding. Delegate only permitted member spending controls.
- **Authorization.** Resolve the binding on the server for [interactive turns](../apps/server/src/routes/agent/chat-post-run.ts), [queued work](../apps/server/src/routes/agent/session-queue-turn.ts) and [triggered runs](../apps/server/src/routes/agent/trigger-run-execute.ts). Check the [fallback path](../apps/server/src/routes/agent/trigger-run-prepare.ts) before it can wake a billable machine. Preserve explicitly configured customer behavior within the same authorized funding boundary.
- **Proxy.** Restrict managed traffic to a fixed upstream, approved operation, content type, allowed model and bounded fields. Reject redirects, arbitrary paths, extra paid features and customer-supplied upstream credentials. Scope tokens to the current team, actor, run, binding and Computer. Expire them on completion or revocation. Apply request, token, concurrency and spend caps even when a user can run commands inside the Computer.
- **Cost.** [DeepSeek's compatible API](https://api-docs.deepseek.com/) is a candidate for the existing Pi integration. Validate streaming, tool calls, cancellation and follow-ups end to end. Its [usage schema](https://api-docs.deepseek.com/api/create-chat-completion/) distinguishes cached and uncached prompt tokens. Store both, count output once and use the effective [provider rates](https://api-docs.deepseek.com/quick_start/pricing/) including time-based pricing where applicable. Verify the provider report independently of the application estimate.
- **Privacy.** Review [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) for the chosen market and account before sending customer data. Explain what is sent, where it is processed and the applicable controls. Reuse [versioned AI notices](../apps/server/src/lib/identity/ai-consent.ts). Enforce the applicable decision at dispatch for all clients and scheduled work, including requests without the optional [consent header](../apps/server/src/middleware/auth/core.ts). Never send saved website credentials to the model.
- **Outage.** A disabled model, unpriced request, missing consent or exhausted allowance stops the next managed provider call. Keep prior results and a clear recovery action. Never substitute a personal subscription or another paid model.

## Cloud Computers

Use the existing Computer registration, presence and transport. Compare a managed sandbox provider with an isolated worker on infrastructure operated by Ngertiin. Start with whichever candidate passes the same qualification below at an acceptable measured cost. Keep the server independent of the provider through create, inspect, resume, pause, destroy and usage operations.

### Lifecycle and failure handling

| Stage                | Required behavior                                                                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Requested            | Authorize the member, resolve the team and reserve quota. Use an atomic unique claim for the pilot member allocation and a stable provider operation ID. Coalesce double sends, refreshes and parallel workers.                            |
| Provisioning         | Create the isolated environment with a pinned image, private disk, scoped network rules, resource limits and one-use join token. Persist the provider reference. On timeout inspect by operation ID before ordering again.                 |
| Ready                | Confirm expected owner, device identity, generation and harness readiness. Recheck eligibility and deliver the queued request once. A late join from an obsolete allocation cannot claim work.                                             |
| Running              | Observe resource use and activity. Separate CPU, RAM, process, transfer and storage limits from total fleet headroom. Protect a busy member from an idle sweep.                                                                            |
| Sleeping             | Confirm pause, close the running interval and retain the private disk. Recheck access and budget on user wake, status probes that can wake, scheduled pre-wake, queue recovery and reconnect.                                              |
| Suspended or unknown | Revoke new work, request stop and verify provider state. Quarantine an unreachable allocation. Reconcile orphan machines, holds and disks before replacement. Suppress repeated scheduled retries and show the reason.                     |
| Offboarded           | Revoke grants, run credentials and device joins immediately. Stop outstanding work safely, export permitted data, enforce retention and verify deletion of disks and snapshots. Never transfer personal sign-ins to an organization owner. |

Reuse [Docker idle and Routine behavior](../apps/server/src/lib/agent/devices/box-docker-sweep.ts) and [Instabox provisioning](../apps/server/src/lib/agent/devices/box-instabox-create.ts) as implementation references. Today [device creation](../apps/server/src/routes/agent/routes-devices-box.ts) distinguishes Docker self-service from administrator-ordered Boxes. Add a narrow self-service operation for the eligible member's own managed Computer. It cannot request arbitrary sharing, images, sizes or billing accounts.

### Provider qualification

- Require an independently isolated execution domain per member and organization, persistent encrypted storage, verified deletion, controlled egress, blocked infrastructure endpoints, restricted service credentials and resource ceilings. Prove separation with two unrelated tenants and two members of the same tenant. A Docker label or a directory prefix cannot establish that boundary. See the [sandboxing guidance for untrusted workloads](https://kubernetes.io/docs/concepts/security/multi-tenancy/#sandboxing-containers).
- Measure first start, warm wake, disk persistence after upgrade, real Pi tool use, available network paths, loss of worker connectivity, capacity exhaustion and provider cost while paused. Check supported harness terms separately before advertising personal sign-in on hosted Computers.
- Limit a pilot Computer to its owner by default. Team-shared execution and a dedicated host offering require separate decisions. Limit launch copy to tested capabilities. A working Linux agent proves command and file execution only. Check browser and desktop interaction separately.
- Operate a bounded fleet. Alert on abnormal signup volume, repeated free grants, concurrent jobs, long-running idle machines, excessive egress, runaway Routines and unexpected provider spend. Support independent pauses for signup, provisioning, managed inference and a single abusive tenant.

## Operator back office

Build `apps/admin` around a searchable customer detail page. Open a workspace from a user, invoice, Computer or safe request reference. Keep the selected organization visible on every write. Show what happened, what it cost, which restriction applied and what action is available. Customer administrators continue to use the workspace's own Settings.

| Area             | First useful view                                                                                        | Controlled actions                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview         | Signups, first successful Bot runs, active teams, failed starts, pending settlements, spend and capacity | Filter by time and affected team, open the relevant queue                                                                                    |
| Customers        | Verified account, memberships, account and team status, plan, recent failures and limits                 | Restrict or restore one team or user with explicit scope, cause and expiry. Use a separate recovery procedure for identity changes.          |
| AI and usage     | Managed model health, token breakdown, holds, posted debits and remaining balance by team and member     | Issue or reverse capped manual grants, set spend limits, disable a model and rotate the server-side key reference through the secret manager |
| Computers        | Owner, team, allocation state, last activity, resource limits, usage intervals and host health           | Request pause, resume within quota, quarantine or drain a worker. Show pending versus confirmed states.                                      |
| Activity         | Run state, trigger type, duration, safe error category, retries and correlated usage events              | Investigate incidents, record a support reason and escalate. Prevent replay of uncertain external effects.                                   |
| Finance          | Subscription, payments, receipts, disputes, provider costs and reconciliation differences                | Review corrections and refunds, reconcile a payment and inspect linked ledger entries                                                        |
| System and audit | Operator roles, plan versions, service switches, action history and refused requests                     | Manage access, stage future plan changes and disable individual services                                                                     |

The AI detail view distinguishes token counts, customer credits and provider cost. For access tokens and API keys, show only ownership, status, expiry and last use. Operators with the appropriate capability can revoke an issued session or request key rotation without retrieving the secret value.

### Operator permissions

1. Start with a separate authenticated operator session, MFA and explicit capabilities. Restrict the operator host and API. A customer administrator or invitee in a normal workspace cannot become an operator. Remove reliance on the five-minute membership cache for sensitive operations and deny revoked sessions promptly.
2. Start read-only. Support can see safe account and operational metadata. Finance can review billing and issue bounded adjustments. Infrastructure can manage machine state without shell access. Platform administrators can manage operator roles and emergency controls. Enforce this matrix server-side for every endpoint, including exports.
3. Audit the existing [conversation and rewake routes](../apps/server/src/routes/admin/agent.ts), [directory mutations](../apps/server/src/routes/admin/directory.ts) and [FinOps drill-downs](../apps/server/src/routes/admin/finops.ts). Disable raw conversation, event payload, impersonation and rerun access in the Cloud pilot. Redact titles, arguments, paths, secrets and message fragments from summaries, search, logs and exports. Restrict or disable existing deletion and MFA reset routes until separately authorized.
4. For each mutation show the target and impact, require a reason, verify current authority, use an idempotency key and append a durable audit record. Request fresh verification for high-impact changes. Prevent an operator from granting themselves additional permissions or credits. A billing correction must explain and reference the original entry.

**Support acceptance case.** A customer says a Routine stopped. Support sees the team, Computer state, timestamp and credit refusal. Finance can inspect the hold and correct an erroneous debit once. The customer can explicitly resume eligible work. Nobody needs to read a prompt, open a terminal or replay a payment.

## Delivery sequence

Each item is a reviewable work unit. Keep the ID stable. Mark it complete only after the stated behavior is observed at the relevant level. Record the revision, environment, result and any remaining gap next to the item. Keep customer data and raw provider payloads out of this file.

| Workstream                                                | Deliverable                                                 | Start when                                                       |
| --------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| [CLOUD-1](#cloud-1--foundation-and-tenant-isolation)      | A shared server that keeps tenant data and credits separate | Confirm D1 before choosing the billing schema                    |
| [CLOUD-2](#cloud-2--operator-back-office)                 | An operator can enroll and support a pilot workspace        | Tenant access rules exist. Enable writes after accounting.       |
| [CLOUD-3](#cloud-3--managed-ai)                           | A real managed Bot run with a reconciled credit debit       | Manual grants and an isolated test Computer are available        |
| [CLOUD-4](#cloud-4--managed-compute-and-zero-setup-pilot) | A browser-only first run and a persistent private Computer  | Evaluate infrastructure during CLOUD-1. Integrate after CLOUD-3. |
| [CLOUD-5](#cloud-5--commercialization)                    | A controlled paid launch with customer billing and support  | Pilot costs and payment responsibilities are understood          |

### CLOUD-1 — Foundation and tenant isolation

**Start here.** Use disposable data in an isolated environment. No payment processor, model key or paid worker is needed.

- [ ] **CLOUD-1.1 Deployment policy.** Add explicit Cloud activation, startup validation, service switches and a safe capability response. Exercise all three deployment profiles against the same build. Verify the old installer and existing multi-org configuration still work without Cloud secrets.
- [ ] **CLOUD-1.2 Scope inventory.** Trace each customer-facing route, worker, queue, cache, stream and file path to its owner and membership check. Fix missing scope before sharing infrastructure. Include unaffiliated personal records and a user who belongs to both teams.
- [ ] **CLOUD-1.3 Entitlements.** Create the versioned pilot assignment, manual funding source and effective access decision. Apply server-side limits on managed features independently of account login. Cover expiry, member removal, suspension and missing state.
- [ ] **CLOUD-1.4 Accounting foundation.** Implement the credit records, atomic holds, settlement, reversal, reconciliation and audit. Run the worked example under concurrency, duplicate delivery, restart and a period change.
- [ ] **CLOUD-1.5 Cloud staging.** Assemble the Cloud deployment profile with private routing, isolated credentials, backup ownership and service health. Inventory legacy billing integrations and deny unsafe operator routes before exposing the environment.

**Exit.** The deployment and tenant access checks in V1 and V2 pass for all resources enabled at this stage. A manual credit granted to A changes neither B's balance nor its permissions. Single-org behavior is unchanged.

### CLOUD-2 — Operator back office

Depends on CLOUD-1.1–CLOUD-1.3 for reads and CLOUD-1.4–CLOUD-1.5 for privileged actions.

- [ ] **CLOUD-2.1 Operator access.** Implement explicit roles, session revocation, MFA and audit. Verify direct calls from an ordinary team admin, a revoked operator and an operator with the wrong role are refused.
- [ ] **CLOUD-2.2 Read-only app.** Ship operator login, overview, customer search, organization detail, activity and usage. Use existing directory and FinOps queries with safe response shapes. Distinguish unknown cost from zero usage.
- [ ] **CLOUD-2.3 Controlled actions.** Add pilot assignment, manual credits, usage limits and scoped suspension. Verify repeat submission, stale data, failed operations and audit history. Wire AI, Computer and payment controls only when the corresponding service exists.

**Exit.** An operator enrolls a pilot team and explains its allowance through the UI. Support cannot change balances or retrieve conversations through any route.

### CLOUD-3 — Managed AI

Depends on CLOUD-1 and manual grants from CLOUD-2. Use an operator-provisioned isolated test Computer until CLOUD-4 is ready.

- [ ] **CLOUD-3.1 Catalog and binding.** Choose the pilot model and a test tariff using D3. Implement platform credential resolution, scoped access and the Ngertiin AI picker. Verify no customer role can alter upstream configuration. Check existing org keys and personal subscriptions.
- [ ] **CLOUD-3.2 Proxy and settlement.** Enforce request limits and reserve before forwarding. Exercise one live streaming turn with a tool and follow-up, then a Routine. Tie provider usage to posted credits and the operator view. Verify cancellation, missing final usage, revocation, restart and a denied overspend.
- [ ] **CLOUD-3.3 Customer usage.** Show selected payer, remaining credits, pending charges, reset date and recovery actions. Test low balance and exhaustion in the web and desktop clients. Preserve provider choices on existing Bots and child Tasks.

**Exit.** A member without a personal harness completes work on a test Computer. Every billable call is settled once or visibly pending. The platform API key stays outside the runtime and client.

### CLOUD-4 — Managed compute and zero-setup pilot

Provider qualification can start after CLOUD-1.2. The integrated pilot requires CLOUD-2 and CLOUD-3. Resolve D5 and D6 before inviting external users.

- [ ] **CLOUD-4.1 Worker qualification.** Compare the provider candidates with the same workload, isolation checks, restart, deletion and measured costs. Record the selected region, capacity ceiling, disk policy and failure behavior.
- [ ] **CLOUD-4.2 Computer lifecycle.** Implement idempotent allocation, join, enrollment, capacity controls, idle stop, wake and offboarding. Test concurrent creation, lost acknowledgments, stale joins, scheduled wakes, a busy machine and an orphan after worker loss.
- [ ] **CLOUD-4.3 First request.** Wire first-send provisioning into onboarding and the existing queue. Complete the CSV scenario with a clean browser account. Refresh during provisioning, wake after sleep and continue from Tauri. Confirm one allocation, one initial request and persistent files.
- [ ] **CLOUD-4.4 Fleet operations.** Add per-team and fleet usage, operator pause and quarantine, abuse limits, alerting and controlled recovery. Conduct a worker drain and a restore to an isolated destination. Verify customer-visible activity without exposing private data.

**Exit.** Invite a bounded cohort only after the pilot checks pass. Review first successful Task rate, time to first useful result, boot failures, pending usage, cost per active team and support incidents. Use the results to set limits and price proposals.

### CLOUD-5 — Commercialization

Use the pilot measurements and D5–D7 to start integration. Resolve D8 before a paid launch. Keep public checkout disabled until reconciliation and recovery are demonstrated.

- [ ] **CLOUD-5.1 Payment authority.** Confirm reuse or replacement of the external Box billing service. Verify webhook authenticity and environment before ingestion. Implement customer mapping, durable payment ingestion, idempotent fulfillment, retries and daily reconciliation. Shadow-check existing subscriptions before cutover.
- [ ] **CLOUD-5.2 Customer billing.** Ship the chosen package, checkout, portal, invoices, renewal, failed payment, cancellation and refund handling. Add top-ups only after the purchased-credit rules are approved. Test incorrect currencies, duplicate events, out-of-order updates and delayed payment confirmations.
- [ ] **CLOUD-5.3 Operational readiness.** Finalize pricing, notices, retention, export, account deletion, incident contacts, support procedures, budget alarms and rollback. Verify operator and customer access after downgrade or cancellation.
- [ ] **CLOUD-5.4 Controlled paid launch.** Run processor sandbox scenarios first. Separately verify an explicitly authorized live purchase and reversal with matching receipt, credits and provider records. Enable a limited cohort, inspect cost and failure signals, then decide whether to open registration.

**Exit.** A paying customer can start from an empty account, complete real work, inspect usage, change or cancel the plan and obtain support. Finance can reconcile the same lifecycle from payment through consumption and refund.

## Verification and rollout

Use two disposable organizations A and B, distinct administrators, two members in A, one member belonging to both, a removed member, an operator per role and a user with no operator access. Exercise the real API and persistence boundary. For UI changes use the running browser and supported Tauri client. A simulated provider can verify failure handling. Record live provider, worker, payment and deployment results separately.

| ID  | Scenario                                                                       | Passing observation                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V1  | Upgrade single-org and existing multi-org installations                        | Existing accounts, grants, sign-ins, workspaces and selected billing paths survive. No unrequested Cloud provisioning, billing requests or plan prompts.                             |
| V2  | Swap teams or revoke membership while queued, connected or downloading         | Other-tenant resources remain inaccessible across reads, writes, events, files, jobs and caches. Revoked access cannot start a new charge.                                           |
| V3  | Switch roles and call protected operator paths directly                        | Denied operations stay denied outside the UI. No transcript, sensitive event payload, terminal or secret appears in support views. Successful mutations have a matching audit entry. |
| V4  | Double-send, cancel mid-stream, restart, lose final usage and retry settlement | No duplicate debit or repeated external effect. Unknown outcomes enter reconciliation. A denied model call cannot select a different payer.                                          |
| V5  | Run the CSV pilot, a shared Bot Task and a scheduled Routine                   | Correct identity and payer on each request. One private allocation per eligible member. A sleeping Computer resumes its own files.                                                   |
| V6  | Exhaust compute, disconnect a worker, suspend a tenant and remove a member     | No extra machine or unaccounted start. Confirmed stop closes usage. Other tenants continue. Private disk retention and deletion follow policy.                                       |
| V7  | Replay checkout events, downgrade, expire, refund and restore billing state    | Each period or purchase is credited once. Balances rebuild from entries. Invoices and refunds match the processor.                                                                   |
| V8  | Restore application data and a Computer, then roll back a release              | No stale access, duplicated run, charge or provisioned machine. Reconcile current processor and worker state before resuming jobs.                                                   |

**Release boundaries.** Use V1–V4 during internal development. Require V1–V6 and the restore drill in V8 for the hosted pilot. Add V7 and the authorized live payment check for paid availability. For public registration, confirm abuse controls and agreed service limits under representative load. A successful pilot establishes only the tested provider, region, Computer type and scale.

**Stop and recovery.** On cross-tenant exposure, unexplained debits, uncontrolled provisioning or lost accounting, disable the affected capability and pause rollout. Keep cleanup, reconciliation, cancellation and permitted support running. Capture safe operation references. Drain or quarantine affected workers, reconcile pending requests and reverse incorrect debits. Restore the previous compatible image or verified backups in isolation. Never roll a financial ledger back over newer payment events. Resume with a small cohort after repeating the affected cases.

## Decision register

All entries are open. Record the selected option, date, owner and evidence when decided. A default below is a starting proposal.

| ID  | Decide before               | Proposed starting point                                                                            | Evidence needed                                                                                                                              |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | CLOUD-1 schema              | One tenant and payer per team, including a solo workspace                                          | Confirm whether any initial customer needs consolidated billing for multiple organizations.                                                  |
| D2  | CLOUD-2 operator rollout    | Private operator app with metadata-only support and separate Finance and Infrastructure privileges | Identify authorized operators, recovery procedure and exceptional access policy.                                                             |
| D3  | CLOUD-3 live model use      | One approved DeepSeek model through Pi and a fixed proxy destination                               | Verify current terms, data handling, model behavior, rate schedule, output caps, key rotation and reporting.                                 |
| D4  | CLOUD-4 provisioning        | One isolated Computer per team member, one size and persistent disk                                | Compare managed sandbox and own worker costs, isolation evidence, availability, startup and deletion guarantees.                             |
| D5  | External pilot              | Invitation-only cohort with capped manual grants and no automatic charges                          | Select cohort size, spend ceiling, reset period, incident owner, abuse thresholds and acceptable startup time.                               |
| D6  | External pilot              | One approved region, explicit retention and export windows                                         | Confirm processing notice, backup retention, deletion behavior and support obligations for the target market.                                |
| D7  | CLOUD-5 payment integration | One processor and currency, hosted checkout, one paid plan to start                                | Check existing Box billing ownership, merchant eligibility, settlement, tax and invoice needs, refund and dispute support.                   |
| D8  | Paid launch                 | Monthly included credits and compute, optional prepaid top-ups, no surprise overage                | Use pilot costs to decide prices, margin, plan limits, bucket order and expiry, proration, grace, pending usage resolution and refund rules. |

Defer dedicated enterprise deployments, multi-region failover, a public model marketplace, multi-organization invoicing and automatic usage overages until a customer need and operating budget justify them.
