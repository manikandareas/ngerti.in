# Ngertiin Cloud implementation plan

**Development plan · 24 December 2026.** Revised from `5be7a326` against application revision `4836f1152f97`. The 19 work items track implementation and release evidence. Supplier qualification, production policies and public prices still need evidence. Existing single-organization development continues.

**Release goal.** From a browser, a verified user can name their Chief of Staff, ask it to turn a CSV into a downloadable report and schedule a follow-up while their laptop sleeps. The first authored request prepares a private Computer and uses Ngertiin AI. The user can inspect each charge, return after pause, recover from an interruption and leave with their data.

**Pilot scope.** One **Cloud Owner** runs Ngertiin Admin and issues capped grants to 5–10 invited users for one full service period. Aim for one useful private workflow per user. Keep the application on the existing VPS. Qualify InstaBox for private execution and DeepSeek Flash through Pi for managed inference. Once the pilot passes, test one prepaid Personal offer in IDR. Keep public signup, unattended purchases and the wider catalog disabled.

| Start here                                                                                               | What it determines                                                                           |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [Implementation order](#delivery-sequence) and [gate owners](#decision-register)                         | Dependencies, owner, exit criteria and what can ship independently                           |
| [Ngertiin Admin](#operator-back-office) and [CLOUD-2](#cloud-2--operator-back-office)                    | Single-owner access, dashboard, recovery and limits on administrative actions                |
| [Customer and operator flows](ngertiin-cloud/experience.md)                                              | Screen behavior, decision points, accessibility, recovery, notifications and incident queues |
| [Service contracts](ngertiin-cloud/contracts.md)                                                         | Proposed endpoints, uniqueness, lifecycle, metering, cleanup and payment rules               |
| [Current implementation](#current-implementation-to-reuse) and [deployment](#application-and-deployment) | Integration points and compatibility constraints                                             |
| [Managed AI](#managed-ai) and [Cloud Computers](#cloud-computers)                                        | Placement, funding, supplier choices and qualification                                       |
| [Pricing](#pricing-proposal) and [unit economics](#unit-economics)                                       | Commercial assumptions, allocations, downside cases and price review                         |
| [Acceptance](#verification-and-rollout)                                                                  | Observable outcomes required for each release                                                |

The master plan owns scope, prices and gates. The linked flows own customer and operator states. The contracts own execution and accounting invariants. These are development defaults for testing behind a flag. Record changes to a default with its revision, owner and acceptance case.

## Scope and decisions

| Build first                                                                                                      | Defer until measured                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| One billing account per organization, one named Personal beneficiary, one private Computer and one managed model | Multiple paid seats, shared managed Computers and consolidated billing                 |
| Free local welcome, explicit authored Send, one executing agent turn per Computer, owner-only Routines           | Concurrent browser agents, public trial, paid proactive defaults and always-on hosting |
| Two separate allowances with one readiness summary, flat customer tariff, prepaid IDR month and manual renewal   | Top-ups, Lite, Pro, Team, autopay, proration and automatic overage                     |
| One Cloud Owner, one private dashboard, audited grants, incident handling and emergency stop                     | Operator invitations, role switching, custom roles and permission editors              |
| Customer lookup, usage, costs and fleet monitoring                                                               | Broad analytics, bulk operations, additional suppliers and a public model marketplace  |

Keep verified accounts, private DMs, scoped memory and artifacts, selected credentials and per-use approval for saved website credentials. Ngertiin owns admission, queueing, events, cancellation, scheduling and recovery. Harnesses retain their native model and tool loops. Do not fork the product to host it.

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
| Operators  | [Admin routes](../apps/server/src/routes/admin.ts) expose directory, FinOps and support operations. [Legacy access](../apps/server/src/routes/admin/auth.ts) uses cached team membership.                                                                                                                  | Keep legacy routes blocked in Cloud. Authenticate the sole Cloud Owner independently of workspace membership.            |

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
| `apps/admin` (new)                                  | Deploy Ngertiin Admin on a private origin. One Cloud Owner uses one dashboard. Centralize authorization for every action in `apps/server`.                                                                                         |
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
Customer web / Tauri                  Ngertiin Admin (private origin)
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

Start with one application replica. The existing [turn lease](../apps/server/src/lib/agent/providers/turn-lease.ts) and [creation guard](../apps/server/src/routes/agent/routes-devices-box.ts) include process-local state. Persist managed authorizations, resource claims, external operation IDs and accounting **before the first funded run**. Test restart with one replica first. Before horizontal scaling, also prove fencing, lease renewal, reconnect routing and recovery across two backends.

## Customer journey

The [screen contract](ngertiin-cloud/experience.md#the-first-useful-result) defines each action. Keep [workspace onboarding](../apps/web/src/views/onboarding/OnboardingFlow.tsx), [first Bot selection](../apps/web/src/views/onboarding/setup/CreateFirstBot.tsx) and [Home introduction](../apps/web/src/components/channels/ChiefIntroduction.tsx) as the entry points. Offer Ngertiin AI as a choice alongside [team AI and own accounts](../apps/web/src/views/settings/AddAgentChoice.tsx). Label the payer. Never manufacture a ready runtime for a machine that does not exist.

For managed setup, **Create & start chat** and **Start chat** open the private DM with a free, deterministic welcome. A first authored **Send** or a separately confirmed **Start Computer** authorizes provisioning. No supplier call occurs on signup, invite, profile save, account preview or refresh. Keep the current customer-funded introduction behavior. Show one status with separate time and AI meters in details. Alert the user without waking a Bot when an allowance or schedule is blocked.

### Placement and changes

| Requested work                              | Allowed execution and payer                                                                                                                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private Chief, DM or owner-only Task        | Member's private Computer and expressly selected eligible account. Managed AI uses that team's allowance.                                                                                                                                                                                               |
| Same owner's additional Bots and Routines   | Reuse the same Computer within this team. Preserve per-session transcripts, native sessions, file grants and memory. Queue overlapping turns on the pilot size. Serialize foreground input and count a running machine once.                                                                            |
| Another actor participates in a Bot or Task | Require a shared Computer, an organization connection and current grants for every actor. Refuse private placement with `team_source_required`. A Team plan never converts a personal disk into a shared disk.                                                                                          |
| Team-owned work                             | Preserve existing eligible [org runtime](../apps/docs/computers/org-runtime.mdx) or customer-managed shared placements. An isolated managed Team Computer needs a separate decision.                                                                                                                    |
| Change account, model or Computer           | Use [move review](../apps/server/src/lib/claude-code-preview/move-review.ts) and [move authorization](../apps/server/src/lib/claude-code-preview/runtime-move-target.ts). Explain the new payer, session continuity, files and affected descendants. Recheck the revision at commit. Keep Bot identity. |

Recheck [Routine placement](../apps/server/src/lib/agent/routine-placement.ts), [project bindings](../apps/server/src/lib/agent/projects/routine-binding.ts) and inherited child Tasks before charging or waking. A member losing access blocks new work. Keep a stopped turn distinct from canceling a continuing responsibility or a schedule. Only the selected group member answers.

## Data and access

### Tenant boundary

Use the existing team as the billing account's scope. Keep user identity global and membership team-specific. A person in two organizations has two independent sets of grants, budgets, managed Computers and usage. An organization owner change preserves the billing account and requires an explicit billing-contact update. No new identity store or parallel tenant directory is needed for the pilot.

For each operation, derive the tenant and actor from authenticated membership and the resource's persisted owner and binding. Validate the requested organization against both. Reject missing or mismatched scope for managed resources. Never infer the paying organization from the last workspace selected in a client. Carry the original owner, initiating actor, Bot, Computer, run and effective payer separately through background work.

Apply the same checks to list, search, detail, write, stream replay, downloads, signed URLs, exports, caches, queues and background jobs. Include projects, conversation descendants, private memory, OAuth connections, Computer grants, marketplace tools and object storage. Keep personal records private inside a team. Use [Computer grants](../apps/server/src/lib/agent/devices/box-access.ts) and [credential inheritance](../apps/server/src/lib/agent/db/credential-source.ts) as starting points. Test users with overlapping memberships as well as unrelated tenants.

Use [managed admission](ngertiin-cloud/contracts.md#ownership-and-admission) for every entry point. The [API](ngertiin-cloud/contracts.md#proposed-api) returns only capabilities appropriate to the current actor. Follow the [persistence contract](ngertiin-cloud/contracts.md#persistence-and-consistency) for authority, uniqueness and retries. Test overlapping memberships, invitations without a paid seat and a removed member who still has a connected device.

## Metering and billing

### Who pays

| Selected model source                | Computer          | AI cost                                     | Compute and persistent disk |
| ------------------------------------ | ----------------- | ------------------------------------------- | --------------------------- |
| Ngertiin AI                          | Ngertiin Cloud    | Team AI credits                             | Team Cloud allowance        |
| Customer API key or personal harness | Ngertiin Cloud    | Customer's chosen provider account          | Team Cloud allowance        |
| Customer API key or personal harness | Personal Computer | Customer's chosen provider account          | Customer infrastructure     |
| Ngertiin AI                          | Personal Computer | Team AI credits if explicitly enabled later | Customer infrastructure     |

Start managed AI on approved Cloud Computers. Validate narrowly scoped proxy access before allowing it on customer-controlled machines. Keep separately funded external Computers distinct from platform-funded capacity. Shared work retains the approved org payer only while all participants still qualify. Automated work uses the same binding and limits. Reject an unavailable binding and explain how to restore access.

The [credit contract](ngertiin-cloud/contracts.md#credit-accounting) defines integer units, holds, period boundaries, cancellation and refunds. Never combine a grant, supplier invoice and customer payment in one balance. The [payment contract](ngertiin-cloud/contracts.md#payment-and-service-periods) defines manual renewal, fulfillment and migration. Treat voice and other separately priced services as ineligible until explicitly costed.

### Two clocks

- **Supplier cost** follows all actual running seconds, allocated storage, outbound traffic and extra fees. Reconcile in the supplier's UTC month.
- **Customer time** counts the union of funded ready intervals, including disclosed idle time. Start on actual readiness for requested use. Exclude boot, speculative pre-wake, failed setup, maintenance and delayed stop overrun. Mark uncertain usage pending. Track every exclusion as a platform cost.
- **Interactive idle** is 15 minutes. **Unattended idle** is two minutes after the last job. Wake scheduled work when due by default. With a 15-minute idle period after every one-minute hourly check, a 60-hour allowance lasts under ten days. Show [the schedule estimate](ngertiin-cloud/experience.md#routine-and-unattended-work) before enablement.
- [Existing Box samples](../apps/server/src/lib/agent/devices/box-usage-history.ts) have minute resolution and a 31-day retention window. Use them for legacy visualization only. Charge from durable, generation-specific intervals.

## Managed AI

**Proposed pilot path.** The customer selects Ngertiin AI. The Bot runs Pi on the allocated Computer. Pi uses the per-run proxy and the server calls the approved DeepSeek Flash model. The customer sees the provider, model and credit source in details. The model identity and tariff are versioned independently from the display name.

Use a platform-owned binding and the [managed request contract](ngertiin-cloud/contracts.md#managed-model-path). Keep the key outside the VM. Check scope, current notice and held funds per call. The most important qualification is an actual Pi tool call and follow-up with a matching usage receipt, plus interruption, ambiguous final usage and recovery.

- **Privacy.** Review [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) for the chosen market and account before sending customer data. Explain what is sent, where it is processed and the applicable controls. Reuse [versioned AI notices](../apps/server/src/lib/identity/ai-consent.ts). Enforce the applicable decision at dispatch for all clients and scheduled work, including requests without the optional [consent header](../apps/server/src/middleware/auth/core.ts). Never send saved website credentials to the model.
- **Outage.** A disabled model, unpriced request, missing consent or exhausted allowance stops the next managed provider call. Keep prior results and a clear recovery action. Never substitute a personal subscription or another paid model.

### DeepSeek procurement assumptions

Use `deepseek-flash` as the candidate alias. Record the actual model revision, request time, tariff, cache hits, cache misses and output independently. The [DeepSeek rate card](https://api-docs.deepseek.com/quick_start/pricing/) checked on 23 December 2026 lists these USD costs per million tokens.

| Flash usage    |  Peak | Off-peak |
| -------------- | ----: | -------: |
| Cached input   | 0.006 |    0.003 |
| Uncached input |  0.30 |     0.15 |
| Output         |  1.20 |     0.60 |

Published peak windows are 01:00–04:00 and 06:00–10:00 UTC on weekdays excluding Chinese public holidays. Version the source calendar and rates. Recheck both before deployment and reconcile against provider reports. Do not promise a fixed number of messages. Across multiple calls at peak rates, 3 million uncached input tokens and 500,000 output tokens cost USD 1.50. Repeated tool calls, long contexts and background work can use that amount at very different speeds.

**Customer tariff v1.** Price a million cached input, uncached input and output tokens at 0.6, 30 and 120 AI credits respectively regardless of time of day. A Personal allowance of 150 credits covers the example above. One credit corresponds to USD 0.01 at this reference tariff. Off-peak savings accrue to the business. Preserve the tariff for the funded period, disclose it before purchase and account for actual upstream spend separately. A supplier increase triggers price review and a spend guard, never a retrospective debit.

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
3. **Adapter.** Follow [supplier qualification](ngertiin-cloud/contracts.md#supplier-adapter-and-qualification) and [lifecycle](ngertiin-cloud/contracts.md#computer-lifecycle). Verify the paid size, deterministic build, credential-free template, supplier deadlines and full cleanup before committing to the product price. Record operator exposure through deletion, including disks left after failed joins.
4. **No accidental starts.** The [current installer](../apps/server/src/lib/agent/devices/box-instabox-create.ts) attempts to disable supplier idle pause. The [free sweep](../apps/server/src/lib/agent/devices/box-free-sweep.ts) skips subscribed teams. The [Docker sweep](../apps/server/src/lib/agent/devices/box-docker-sweep.ts) handles Docker pre-wake. Build a separate funded policy across trial, grant and paid paths. A provider idle pause may wake on use. Explicitly pause on cutoff, verify the result and maintain a provider-enforced maximum runtime.

### Provider qualification

- Require an independently isolated execution domain per member and organization, persistent encrypted storage, verified deletion, controlled egress, blocked infrastructure endpoints, restricted service credentials and resource ceilings. Prove separation with two unrelated tenants and two members of the same tenant. A Docker label or a directory prefix cannot establish that boundary. See the [sandboxing guidance for untrusted workloads](https://kubernetes.io/docs/concepts/security/multi-tenancy/#sandboxing-containers).
- Measure first start, warm wake, disk persistence after upgrade, real Pi tool use, available network paths, loss of worker connectivity, capacity exhaustion and provider cost while paused. Check supported harness terms separately before advertising personal sign-in on hosted Computers.
- Limit a pilot Computer to its owner by default. Team-shared execution and a dedicated host offering require separate decisions. Limit launch copy to tested capabilities. A working Linux agent proves command and file execution only. Check browser and desktop interaction separately.
- Operate a bounded fleet. Alert on abnormal signup volume, repeated free grants, concurrent jobs, long-running idle machines, excessive egress, runaway Routines and unexpected provider spend. Support independent pauses for signup, provisioning, managed inference and a single abusive tenant.

## Pricing proposal

**First paid test, Indonesia.** One named Personal seat, Rp149,000 for one prepaid calendar month, manual renewal, one private Computer, 60 Computer hours and 150 AI credits. Quote the actual final amount before payment. Confirm whether the target price can include applicable charges before enabling sales. Use a hosted local payment method only after merchant approval and end-to-end reconciliation. Keep self-hosted access independent of Cloud subscriptions.

**Commercial limits.** No automatic overage, transfer of private disks, seat reassignment mid-period, paid add-ons or automatic renewal in the first release. An invitation alone creates no paid resource. Validate willingness to pay with actual purchase and manual renewal. Unlimited use and “always running” are outside the Personal offer.

### Monthly catalog

Only Personal advances from pilot to the paid test. Other rows are modeling scenarios. Hide them from checkout and the picker.

| Offer        |            Price in IDR | Included Computer time |   AI credits | Modeled AI budget in USD | Intended use                      |
| ------------ | ----------------------: | ---------------------: | -----------: | -----------------------: | --------------------------------- |
| Lite         |                  99,000 |                   30 h |           50 |                     0.50 | Occasional work                   |
| **Personal** |             **149,000** |               **60 h** |      **150** |                 **1.50** | First paid offer for everyday use |
| Pro          |                 299,000 |                  180 h |          400 |                     4.00 | Frequent Tasks and Routines       |
| Team         | 149,000 per paid member |          60 h per seat | 150 per seat |            1.50 per seat | Deferred multi-seat hypothesis    |
| Trial        |        0 for seven days |              5 h total |     10 total |               0.10 total | Later, limited acquisition test   |

- Each modeled seat includes one 2 vCPU / 4 GiB Linux Computer and 20 GiB persistent disk. Set and disclose network, concurrency and operation limits before purchase. Offer browser control, account sign-in and mobile or desktop actions only to the extent actually tested.
- Validate multi-seat demand separately. First consider invoicing independent Personal seats together. A future Team pool would require per-member ceilings, authorized seat purchases, revocation on reassignment and a fresh private disk. Shared managed execution requires an independently qualified team environment.
- Test the proposed free trial only after measuring first-task credit needs and abuse controls. A 10-credit grant cannot guarantee a multi-tool Task. One fully used trial with seven days of excess disk models USD 0.5546 before overhead. Seven more retention days add USD 0.3696. Price acquisition using the whole lifecycle and observed paid conversion. Cap grants per verified beneficiary and per fleet. No silent conversion.

### Funding and exhaustion

| Condition                    | Customer experience                                                          | Server behavior                                                                                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Managed AI credits run out   | Show the next funded date or expiry and eligible customer accounts.          | Deny the next managed call. Preserve the Task and any confirmed work. Resume on another payer only after the user selects it.                                                 |
| Computer hours run out       | Show the affected Computer, remaining AI credits and recovery options.       | Block new starts and wakes. Stop safely at the funded deadline. Preserve files and reconcile any unconfirmed work. A personal model account cannot bypass the Computer quota. |
| Customer connects an account | Show the account, Computer and costs that remain before confirming a change. | Preserve unused managed credits. Never consume them as fallback for a customer-funded call.                                                                                   |
| Trial or paid period ends    | Show the last access date, export option and deletion deadline.              | Stop new managed spend at cutoff. Preserve unsettled entries and count retained disks against the operator budget until confirmed deletion.                                   |

### Optional prepaid add-ons

Deferred. Reprice each candidate using its actual payment method before offering it.

| Offer                                              | Modeled incremental cost in IDR | Proposed retail in IDR |
| -------------------------------------------------- | ------------------------------: | ---------------------: |
| 25 additional Computer hours                       |                           8,075 |                 19,000 |
| 100 additional Computer hours                      |                          32,300 |                 69,000 |
| 100 AI credits                                     |                          19,000 |                 29,000 |
| 500 AI credits                                     |                          95,000 |                139,000 |
| 20 GiB additional disk, one 730-hour month         |                          30,514 |                 49,000 |
| Separate always-on Computer with 20 GiB, 730 hours |                         266,304 |                449,000 |

These figures use full marginal rates beyond included pools. They exclude transaction fees, transfer, maintenance, support, tax and exchange-rate variation. A separate always-on offer would require its own capacity and availability terms, explicitly overriding regular idle pause. Do not debit included hours again. Verify storage resize and downgrade behavior before selling disk. Top-ups require explicit purchase, order of consumption, expiry, refund and cancellation rules. Do not automatically charge a saved payment method on exhaustion.

A fixed Rp4,000 [virtual account fee](https://midtrans.com/id/biaya) alone is 21.1% of a Rp19,000 purchase before any taxes on fees. A 5% fee budget with that fixed charge needs at least Rp80,000. Verify the digital-product merchant quote. Bundle smaller amounts, restrict payment methods or drop the SKU if actual net proceeds miss the approved floor.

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

Use **one shared supplier plan per provider workspace**. The monthly fee includes usage credit. The workspace pays the greater of the minimum and qualifying usage under this model. A paid Ngertiin Pro customer does not require an individual InstaBox Pro subscription.

### Pilot budget

Grant at most one Personal allowance per invited user for one month. At ten fully funded seats, 600 Computer hours cost USD 10.20 at list rates. The ten 20 GiB disks fill the Pro pool. In a single supplier month with no other usage, budget USD 20 for the workspace minimum and USD 15 for AI. The USD 35 subtotal excludes qualification, taxes, transfer, setup, support, retained disks and infrastructure. Each additional supplier month the workspace stays subscribed incurs its own minimum, even if it contains only a few days of service.

Before each cohort, the Cloud Owner records the actual maximum spend by supplier and billing window. Include committed minimums, outstanding reservations, expected cleanup through deletion and reporting lag. Alert at 80% of that budget. At 95% stop new grants and provisioning, preserve the remaining buffer for covered work and cleanup, and notify the Cloud Owner. Reject any request whose worst-case cost exceeds uncommitted funds regardless of threshold. A missing ceiling disables external spend. Keep the pilot's grant cost separate from paid demand and revenue.

### Reproducible monthly forecast

Let `L`, `P`, `R` and `T` count paid Lite, Personal, Pro and Team seats. Assume one machine per seat exists all month, actual supplier hours match included hours, every AI allowance is used, no trials, no overages, no provisioning overhead and no transfer or start surcharges. Set outbound_GiB to zero in these fixtures. Keep more precision than the displayed USD figures and round at the aggregate rupiah amount.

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

The previous bootstrap split (45% product, 20% acquisition, 15% infrastructure, 20% retained cash) is only a discretionary policy for **distributable cash after obligations**. Do not allocate the full modeled remainder while fees, unpaid delivery, taxes or refunds are unresolved.

### Scale and sensitivity

| Personal customers |  Gross IDR | Supplier plan | Supplier cost USD | Remaining IDR | Remaining share |
| -----------------: | ---------: | ------------- | ----------------: | ------------: | --------------: |
|                  5 |    745,000 | Pro           |             20.00 |      -352,000 |          -47.2% |
|                  9 |  1,341,000 | Pro           |             20.00 |        70,400 |            5.2% |
|                 10 |  1,490,000 | Pro           |             20.00 |       176,000 |           11.8% |
|                 20 |  2,980,000 | Pro           |             36.46 |       919,260 |           30.8% |
|                 50 |  7,450,000 | Builder       |            100.00 |     2,880,000 |           38.7% |
|                100 | 14,900,000 | Builder       |          180.3728 |     6,632,917 |           44.5% |

- **Break-even for modeled costs.** Nine Personal customers cover only the costs and reserve included above. Company break-even also depends on payroll, support, tax and acquisition. If Ngertiin carries the full [Hostinger KVM 8](https://www.hostinger.com/id/hosting-vps) public 24-month renewal equivalent of Rp853,900/month plus Rp100,000 operations, the threshold rises to 13 and the 20-customer remainder falls to 15.6%. Confirm the actual hosting agreement.
- **Utilization.** At 20 Personal customers and 50% consumption of both hours and AI, disks stay constant. The remainder rises to Rp1,398,060 (46.9%). If all 20 machines run for 730 hours, InstaBox Pro alone would cost USD 264.26 before other charges. Treat unexplained idle time as an operational alert.
- **Plan selection.** Under the full-use Personal assumptions, Builder first beats Pro at 45 seats. At 44, Pro costs USD 99.484. At 45, Pro costs USD 102.11 versus Builder's USD 100. Recalculate with actual fleet mix, concurrency and retention before changing supplier plans.
- **Pricing test.** At 20 identical paid seats, full consumption leaves Rp29,653 per Lite seat (30.0%), Rp45,963 per Personal seat (30.8%) or Rp94,703 per Pro seat (31.7%). Use roughly 30% at full usage and 45–55% at lighter usage as targets to investigate. Trial subsidies, support and platform overhead can lower these estimates. Reprice or adjust future quotas if measured costs miss the target.

### Downside and pricing decision

Stress the 20-seat case before approving a price. The following incremental amounts apply to the Rp919,260 remainder. Keep distinct assumptions visible and avoid deducting expenses twice.

| Additional assumption                                        | Calculation                               | Amount in IDR |
| ------------------------------------------------------------ | ----------------------------------------- | ------------: |
| Four expired disks retained for 30 days beyond the full pool | 4 × 20 GiB × 720 h × USD 0.00011 × 19,000 |       120,384 |
| Setup, failed starts and pre-wake beyond included time       | 60 VM-hours × Rp323                       |        19,380 |
| Support, including founder time                              | 20 seats × 15 minutes × Rp60,000/hour     |       300,000 |
| Hypothetical reduction in usable gross receipts              | 10% × Rp2,980,000                         |       298,000 |
| **Remaining after all four assumptions**                     | **Rp919,260 less Rp737,764**              |   **181,496** |

Only about 6.1% of receipts remains under this stress case. The 10% reduction tests sensitivity to taxes or discounts and makes no claim about the tax rate. Replace it with verified amounts. Separately, accepting a 4 vCPU / 8 GiB machine at the same hours would add Rp387,600 of compute across the base cohort. Block that substitution until funding is reviewed.

The Cloud Owner reconciles costs monthly by plan, seat, supplier workspace and cohort. Replace estimates with actual settlement currency, fees, tax treatment, refunds, support time, additional infrastructure, pre-wake, trial losses, retained disks and unassigned usage. Show billed, collected, earned and deferred amounts separately. Use a reserve only for risk still outstanding. Track contribution after direct costs, support and allocated fixed hosting alongside the cash view. The [release gates](#verification-and-rollout) determine when to expand. If the economics fail, adjust price, idle policy or allowance for future offers and retest. Honor funded terms.

### Supplier reconciliation

Compare [per-machine usage](https://instabox.sh/docs/use-cases/multi-tenant-compute) from `GET /v1/usage/machines`, including deleted machines and all pages, to the allocation ledger. Those rows show list costs before shared allowances. Reconcile workspace totals with [billing and usage](https://instabox.sh/docs/account/billing) at `GET /v1/usage`, the supplier invoice and the UTC `ratedUntil` watermark. Data may lag by an hour. Track the difference as unreported until covered. Enforce live limits using local holds and activity, then reconcile. Keep supplier minimums and pool discounts separate from customer balances. A workspace cost correction must never mint a second grant or retroactively change a customer's tariff.

## Operator back office

**D2 decision · 24 December 2026.** The founder is the sole **Cloud Owner**. One named internal account handles support, finance, infrastructure and platform administration in Ngertiin Admin. Customer administrators manage their own organizations in workspace Settings. Owning a workspace, paying for a plan or accepting an invitation grants no Cloud Owner access.

Defer operator invitations, role switching, custom roles and permission editors until someone else needs delegated access. Never share the owner's account.

### Ngertiin Admin

Use one private dashboard in `apps/admin`. Start with [owner access and recovery](#operator-permissions). After an internal user completes one private run, build the [read-only workflows](ngertiin-cloud/experience.md#operator-workflows) and then enable the bounded actions below. Carry the selected organization and case reference across sections. Show the environment, data freshness and exact target before any change.

| Section         | What the Cloud Owner can see                                                                                | Actions                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Overview        | Signups, active teams, successful first runs, failed starts, unsettled usage, spend and available capacity  | Filter by time and team and open the affected record or incident.                                                             |
| Customers       | Verified account, memberships, plan, limits and a timeline of safe status changes                           | Find an exact account or support reference. Suspend or restore a specific user or team with a reason and duration.            |
| AI & Credits    | Model health, token counts, included credits, holds, debits, expiry and available balance                   | Issue capped grants, correct a linked debit once, manage limits, disable a model or request key rotation.                     |
| Cloud Computers | Team, member, generation, state, last activity and lease, idle deadline, disk sync and pending stops        | Pause or quarantine the selected generation, or drain a worker. Track confirmation and reconcile before lifting restrictions. |
| Billing         | Payer, allowance period, usage, supplier costs and reconciliation differences                               | Inspect linked entries and flag exceptions. Add invoices, payment reconciliation and cash refunds in CLOUD-5.                 |
| Incidents       | Blocked Routines, failed starts, unmatched machines, overdue holds, budget alerts and notification failures | Acknowledge, contain, record a safe next action and close after verification.                                                 |
| Audit Logs      | Owner sign-ins, lookups, accepted and denied actions, reasons, timestamps and safe before/after values      | Filter by action, team or case. History is read-only.                                                                         |
| Settings        | MFA, recovery status, owner sessions, plan versions, service switches and emergency stop state              | Revoke sessions, manage recovery, stop affected services and restore admission after reconciliation.                          |

Keep customer credits, supplier costs and actual cash movements distinct. Link Billing to the [monthly cost comparison](#where-one-personal-payment-goes) by plan and supplier workspace. Show paid versus trial hours, retained disks, transfer, unused minimums, exchange rates, fees and the latest reporting time. Label estimates. Surface unmatched resources, overdue stops and remaining spend capacity in Overview.

### Operator permissions

1. **One identity.** Provision the owner through private setup. Require a separate sign-in and MFA on the restricted admin origin. Keep the API closed when the owner is missing or ambiguous. Never promote the first signup or use the legacy admin membership cache. Check the current owner, session, action and resource scope centrally in `apps/server` on every request, including direct calls and exports. Enforce revocation immediately.
2. **Recovery.** Give the owner a recovery method that survives loss of the MFA device, such as offline single-use codes. Verify recovery, invalidate the used code and old sessions, re-enroll MFA and record the event. Keep customer identity recovery separate. Never reopen legacy MFA reset or team deletion routes.
3. **Privacy.** Restrict lookups to operational metadata and masked identifiers. Exclude messages, titles, prompts, tool arguments, commands, filenames, paths, screenshots, raw events and secrets from screens, search, logs and exports. Show credential ownership, status, expiry and last use. Route key rotation through the secret manager without returning key values. Keep impersonation, shell access, manual reruns and bulk exports disabled. Keep the legacy [conversation](../apps/server/src/routes/admin/agent.ts), [directory](../apps/server/src/routes/admin/directory.ts) and [FinOps](../apps/server/src/routes/admin/finops.ts) routes blocked in Cloud.
4. **Controlled changes.** Start read-only. Show the target and impact. Require a case reference, reason, expected revision and idempotency key for each business change. Recheck MFA for high-impact changes. Record successful and denied actions in an append-only audit log. Link corrections to the original entry. Reject stale writes and return the original result for identical retries.
5. **Solo limits.** Deny self-grants, adjustments to the owner's own balance and attempts to expand the owner's authority. Disable every action that requires an independent reviewer, including above-limit corrections and exceptional customer identity overrides. Re-authentication cannot serve as a second approval. Keep unresolved cases visible without applying the change.
6. **Emergency stop.** Allow the owner to halt new work globally or by service or team. If the audit store is unavailable, block grants, new spending, limit increases and reactivation. Keep an independently logged, authenticated stop-only path available. Preserve cancellation, cleanup and reconciliation. Require fresh verification and reconciliation before reopening. Customer-funded work still needs valid customer authorization.

**Acceptance example.** A customer reports a stopped Routine. The Cloud Owner opens the support reference, sees the affected team, Computer state, time and credit refusal, then checks the linked hold. If a debit was incorrect and within the correction limit, the owner reverses it once and records why. The customer decides whether to resume. The entire case can be resolved without opening a conversation, waking the Computer or replaying a payment.

## Delivery sequence

Execute work by dependency. The Cloud Owner is accountable for the solo release. Work areas below describe engineering and business responsibilities. They require no additional operator accounts. Each checkmark requires a revision, environment, passing evidence and recorded limitations. Keep production identifiers and raw payloads out of this document.

| Stage                          | Work area          | Work and dependencies                                                                                                              | Demonstrable result                                                                                                           |
| ------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0 · feasibility and guardrails | Platform + runtime | Verify CLOUD-1.1 and 1.2. Independently qualify CLOUD-4.1 with a disposable environment under a separately authorized spend ceiling. | Three safe profiles. Known machine size, recovery and price. A measured Pi turn. Stop provider-dependent buildout on failure. |
| 1 · funded core                | Server             | CLOUD-1.3–1.5 and CLOUD-2.1. Agree D1 and D8a before writes. Test synthetic grants and injected failures. Verify D2 before owner access. | No duplicate grant or lost machine after a crash. The owner can recover access and stop spending. Legacy admin routes stay closed. |
| 2 · internal product           | Runtime + web      | CLOUD-3.1–3.3 and CLOUD-4.2–4.3 after stages 0–1. Integrate compute and AI at the first user message.                              | A fresh account completes the CSV journey and can explain its time and credits.                                               |
| 3 · operated pilot             | Operations         | CLOUD-2.2–2.3 and CLOUD-4.4 after the internal flow. Resolve D2–D6 before invitations.                                             | One Cloud Owner can trace, contain and resolve failures without seeing private work.                                          |
| 4 · paid Personal              | Finance + product  | After one measured pilot period, resolve D7 and D8b. Complete CLOUD-5.1–5.4.                                                       | One approved prepaid offer, verified purchase, expiry, renewal and refund. Public signup stays off pending separate review.   |

### First change to implement

Start CLOUD-1.1 in [platform config](../apps/server/src/config/platform.ts), [instance policy](../apps/server/src/lib/instance/policy.ts) and a team-scoped read-only summary. Test with Cloud absent, disabled, conflicting and enabled. A verified member without a grant sees no funded actions. Offer an access request only if the organization can assign a seat. A viewer outside the team gets no team details. The test must observe zero supplier requests, generated greetings, checkout attempts and balance writes. This change requires no live keys. In parallel, prepare a disposable supplier qualification worksheet with template and SDK revisions, allowed spec, order ID, join time, wake time, invoice, observed processing location and cleanup receipt.

### CLOUD-1 — Foundation and tenant isolation

- [ ] **CLOUD-1.1 Deployment policy.** Build the first change above. Add independent switches for enrollment, new provisioning, managed AI, payment and global stop. Missing paid configuration fails closed. Verify V1.
- [ ] **CLOUD-1.2 Scope inventory.** Map each API, queue, stream, storage path, cache, signed download, export, CLI and scheduled job to owner, team and authorization revision. Include actor changes and overlapping memberships. Verify V2.
- [ ] **CLOUD-1.3 Entitlements.** Implement the named seat, versioned allocation, manual grant source, expiry, account authority, effective access and revocation checks. Verify model and Computer funding independently in V2 and V9.
- [ ] **CLOUD-1.4 Accounting and claims.** Implement [durable records](ngertiin-cloud/contracts.md#persistence-and-consistency), run leases, idempotent outbox, holds, interval accounting and reconciliation. Verify V4, V14 and V15 with fixtures before connecting live services.
- [ ] **CLOUD-1.5 Staging and containment.** Isolate deployment, secrets, backups and routing. Inventory billing writers, exclude legacy paid flags, and disable unsafe operator routes in Cloud. Prove V1, V3 and an initial restore in V8.

### CLOUD-2 — Operator back office

- [ ] **CLOUD-2.1 Cloud Owner access.** Establish one private owner identity, MFA, immediate session revocation, verified recovery, centralized server checks, audit logging and independent emergency stop. Test V3 before exposing the admin API. Keep workspace and legacy admin sessions out.
- [ ] **CLOUD-2.2 Dashboard and monitoring.** After the internal flow, deliver the [eight sections of Ngertiin Admin](#ngertiin-admin) in one dashboard. Start with read-only customer lookup, safe activity history, balances, fleet status, incidents and audit history. Trace a blocked Routine from one support reference in V16.
- [ ] **CLOUD-2.3 Customer and service controls.** Enable capped grants, linked reversals, limits, suspension, quarantine and scoped service controls. Verify stale and repeated requests, revoked sessions, self-grant refusal, correction limits and recovery in V3, V6 and V15. Keep actions requiring an independent reviewer disabled. Cash refunds belong to CLOUD-5.

### CLOUD-3 — Managed AI

- [ ] **CLOUD-3.1 Managed offer.** Create the separate platform binding, fixed catalog, per-processor notice version, private placement and deferred offer in the first-chat picker. Cover background dispatch and missing headers. Verify V9 and V13.
- [ ] **CLOUD-3.2 Metered proxy.** Implement [request limits, holds, streaming receipts and cancellation](ngertiin-cloud/contracts.md#managed-model-path). Prove the same call cannot settle twice and a new tool call can. Verify V4 and V13–V15.
- [ ] **CLOUD-3.3 Usage experience.** Show payer, limits, actual time, posted and pending credits, expiry, recovery and support references. Verify V9, V16 and V17 with real clients.

### CLOUD-4 — Managed compute and zero-setup pilot

- [ ] **CLOUD-4.1 Qualify first.** Test actual paid size, storage, latency, supplier operation keys, active lease, maximum runtime, explicit pause, unauthorized wake prevention, cold restore and deletion. Prove an isolated Pi tool round-trip, cancellation and itemized cost. Save the template, network and data-processing evidence. No external tenant data. Run supplier portions of V5, V10–V14 and V18.
- [ ] **CLOUD-4.2 Computer authority.** Apply [one lifecycle](ngertiin-cloud/contracts.md#computer-lifecycle) to ordering, wake paths, scheduling, usage, repairs and removal. Reconcile tombstones, late joins and retired generations. Verify V6, V10, V12 and V14.
- [ ] **CLOUD-4.3 First useful result.** Integrate [first Send](ngertiin-cloud/contracts.md#first-authored-send) into the Chief DM and direct Task paths. Check the deferred profile, a second device, a changed selection and a refresh. Verify V5, V9 and V17.
- [ ] **CLOUD-4.4 Fleet operations.** Build inventory reconciliation, alerts, schedule impact preview, independent notifications, retention, export, deletion and restore. Verify V6, V8, V11, V16 and V18.

**Pilot exercise.** Give a verified workspace a bounded grant. A member without a harness starts their private Chief and asks for a report from an uploaded CSV. Verify a downloadable file, a revision after idle pause and a scheduled follow-up with the laptop asleep. A second member and an unrelated organization cannot access the member's Computer, report or private sign-ins. The Cloud Owner explains usage and failures without opening the conversation.

### CLOUD-5 — Commercialization

- [ ] **CLOUD-5.1 Payment authority.** Confirm the processor and customer mapping. Implement verified events, late-payment handling, fulfillment, daily settlement reconciliation and safe legacy migration. Test [status lookup](https://docs.midtrans.com/docs/get-status-api-requests) if using Midtrans. Exercise V7 and V15 in a sandbox.
- [ ] **CLOUD-5.2 Paid experience.** Ship the quote, one-month checkout, pending receipt, manual renewal reminders, cancellation, dispute, export and deletion flows. Verify V7 and V17, including mobile payment return.
- [ ] **CLOUD-5.3 Readiness.** Approve commercial disclosures and the operating budget. Prove incident response, continuity, full-cost forecast, backup recovery, customer requests and safe operation during owner absence. Verify V8, V11 and V18.
- [ ] **CLOUD-5.4 Controlled paid launch.** After sandbox verification, separately authorize one real payment and reversal. Match processor settlement, receipt, period, balances and refund. Enable a small paid cohort only after the paid gate. Keep enrollment reversible.

## Verification and rollout

Use two disposable organizations A and B, distinct workspace administrators, two members in A, one member belonging to both and a removed member. Test one Cloud Owner with active, revoked and recovered sessions. Use an ordinary customer, a workspace owner and a legacy administrator as negative cases for admin access. Exercise the real API and persistence boundary. For UI changes use the running browser and supported Tauri client. Record simulated provider, live provider, worker, payment and deployment results separately.

| ID  | Scenario                                                                                                                      | Passing observation                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | Upgrade single-org and existing multi-org installations                                                                       | Existing accounts, grants, sign-ins, workspaces and selected billing paths survive. No unrequested Cloud provisioning, billing requests or plan prompts.                                    |
| V2  | Swap teams or revoke membership while queued, connected or downloading                                                        | Other-tenant resources remain inaccessible across reads, writes, events, files, jobs and caches. Revoked access cannot start a new charge.                                                  |
| V3  | Test direct API access, session revocation, MFA recovery and audit failure under the [owner checks](#cloud-owner-verification). | Only the active MFA-verified owner has access. Old sessions stay invalid. Audit events contain no private content. Emergency stop works independently.                                      |
| V4  | Double-send, cancel mid-stream, restart, lose final usage and retry settlement                                                | No duplicate debit or repeated external effect. Unknown outcomes enter reconciliation. A denied model call cannot select a different payer.                                                 |
| V5  | Run the CSV pilot, attempt shared placement and schedule a Routine                                                            | Reject a private placement for another actor. Allow authorized shared work only with a valid org connection and shared Computer. Wake the correct private disk for owner work.              |
| V6  | Exhaust compute, disconnect a worker, suspend a tenant and remove a member                                                    | No extra machine or unaccounted start. Confirmed stop closes usage. Other tenants continue. Private disk retention and deletion follow policy.                                              |
| V7  | Replay checkout events, renew early, expire, refund and restore billing state                                                 | Each period or purchase is credited once. Balances rebuild from entries. Invoices and refunds match the processor.                                                                          |
| V8  | Restore application data and a Computer, then roll back a release                                                             | No stale access, duplicated run, charge or provisioned machine. Reconcile current processor and worker state before resuming jobs.                                                          |
| V9  | Defer setup, preview, reopen, refresh and send from two tabs                                                                  | Welcome and profile cost zero. One logical message yields one start, one private binding and no synthetic prompt. A stale Chief cannot dispatch.                                            |
| V10 | Overlap Bots, cron, one-time and webhook runs, then cross a period                                                            | One executing turn at a time. One clock, no duplicate wake, two-minute unattended and 15-minute interactive tails. Record true supplier overhead.                                           |
| V11 | Replay the economic fixtures, delayed usage and deleted machine history                                                       | Reproduce the 20-seat split, the 44/45 crossover, 100-seat case and downside scenario. Explain every difference between supplier list cost, invoice, receipts and credits.                  |
| V12 | Exhaust or suspend with a machine active, then exercise status, files, maintenance, external connections, resume and triggers | Explicit pause confirmed. No implicit paid wake. No use of another account. Unexpected provider activity is contained and never charged to the customer.                                    |
| V13 | Submit managed requests without optional usage flags or notice, with invalid limits, and concurrently                         | Rebuild or reject before forwarding. Enforce notice server-side and bounded holds. Same token breakdown yields the same customer debit across rate windows. Supplier cost remains separate. |
| V14 | Lose the backend during create, stream, active turn, stop and failed deletion                                                 | Supplier deadline ends spend within the authorized bound. No repeated external effect. Restart finds every hold and resource. Failed deletion remains visible until confirmed.              |
| V15 | Race 70 and 50 against 100 credits, cross expiry, dispute and refund                                                          | Reproduce [credit arithmetic](ngertiin-cloud/contracts.md#credit-accounting). No negative available balance, leaked old grant, duplicate fulfillment or refund.                             |
| V16 | Block a Routine with no AI credits and the Computer asleep                                                                    | Notice and email job recorded within 60 seconds without a paid wake. The Cloud Owner locates the cause from one reference. No silent catch-up.                                              |
| V17 | Test narrow web, Tauri, keyboard and screen reader in both themes                                                             | Correct payer and actionable recovery in every state. Queued drafts survive refresh. Payment return, receipts, export and cancellation are usable.                                          |
| V18 | Measure cold and warm setup, sustained load, lost memory and provider failure                                                 | Record latencies, peak memory, reconnect, denied access, spend, alert routing and cleanup. No unexpected size, uncontrolled execution or resubmitted side effect.                           |

### Cloud Owner verification

CLOUD-1.5 verifies that legacy admin routes stay closed. In CLOUD-2.1, test private access, recovery, audit and emergency stop with fixtures. In CLOUD-2.2–2.3, repeat those checks against the dashboard and each enabled action.

- With no configured owner or more than one configured owner, the private API stays closed. Customer sessions, workspace administrators and legacy admin cookies cannot access it. A revoked owner session fails on its next request. After a lost-device recovery, neither the old session nor the consumed recovery code works.
- Trace an incident across Customers, AI & Credits and Cloud Computers. Verify that each view stays scoped to the selected team. Search results, audit entries and exports reveal no customer content or secrets.
- Record allowed lookups, successful changes and denied attempts. Retry a capped grant and a linked correction. Each posts once. Reject changed inputs under the same key, stale revisions, self-credits and changes requiring another reviewer, including direct API calls.
- Disconnect the audit store. A grant and a request to reopen service must fail. Emergency stop still blocks new spend and records an independent incident. Reconcile it before restoration. Confirm automatic limits still contain spend while the Cloud Owner is unavailable.

### What the pilot must teach us

Measure each step from invitation through verified sign-in, selection, first authored Send, ready Computer, useful result, return after pause, successful unattended work, checkout and manual renewal. Use distinct eligible seats for conversion and individual attempts for reliability. Record elapsed time, safe outcome codes, client type and policy revision. Never collect filenames, message contents or model output for this analysis.

Count a useful result when a customer retrieves a requested deliverable or confirms the work helped. For the CSV exercise, verify that the download opens and the customer can request a revision. Report non-activation, timeouts and invited users who never signed in. Measure startup from accepted Send or explicit Start to a joined, dispatchable Computer. Report time to usable output separately. A fast welcome cannot hide a slow start.

During the unpaid pilot, ask which work required a persistent Computer and whether the customer would pay the proposed total. Compare those answers with actual returns to saved work, successful unattended runs and support effort. If most participants use only chat, test a simpler hosted AI offer before expanding fleet commitments. Count only settled, non-refunded purchases and eligible manual renewals as payment evidence. Report the raw counts for a small cohort.

### Release gates

These thresholds are proposed engineering and product targets. Document failures and denominators with the evidence. They are not measured service guarantees.

| Gate                 | Pass criteria                                                                                                                                                                                                                                                                                                                                                                                                                                          | If missed                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Supplier feasibility | Disposable 2 vCPU / 4 GiB machine and 20 GiB disk match quoted and observed charges. Pi tool follow-up, independent stop, non-waking reads, deletion and restore are demonstrated. Verify supplier terms and placement constraints.                                                                                                                                                                                                                    | Reprice or requalify before relying on that provider. Capability and synthetic tests can continue.   |
| Invited pilot        | V1–V6 and V8–V18 for enabled paths, using fixtures for payments. Real hosted CSV, Routine and recovery work. Prove owner alert delivery, MFA recovery and automatic containment during owner absence. Record support hours. Set per-team, per-run and global cash caps with headroom for reporting lag and cleanup.                                                                                                                                    | Hold invitations. Any failed isolation or unexplained duplicate debit blocks release.                |
| Paid Personal        | Observe one full pilot period. At least 80% of invited users produce a useful result within 24 hours of first sign-in. Count invitees who never signed in as unactivated at cohort close. Review every failure. Measure at least 20 cold and 20 warm starts from Indonesia, p90 ready within 45 s and 20 s respectively. Verify V7, payment cases of V15/V17, and an authorized live round trip. Reconcile all charges and account for every resource. | Fix the failed case or revise scope before any sales. No trial-to-paid conversion.                   |
| Wider registration   | Observe a complete paid period and manual renewals. Validate actual demand, net contribution after tax and support, churn, incidents, available capacity and support coverage. Proposed floor is 20% remaining after direct costs, allocated hosting, support, applicable taxes and reserve at measured usage, with positive full-use contribution. Review if support exceeds 15 minutes per paid seat per month.                                      | Keep the cohort capped and revise future offers. Do not count unredeemed advance receipts as profit. |

Run a staged load test with the intended admission ceiling and a short burst at twice that demand. Verify controlled queueing or refusal before extra spend, bounded memory, no cross-team data, and responsive cancellation, history and billing. The pilot limit is the lowest proven capacity across backend, supplier, model and support. Use off-host encrypted backups and isolated restores. Initial paid targets are at most 15 minutes of application data loss and four hours to restore core service. Reconcile external events and unresolved authorizations before enabling work. No promise of VM-disk recovery beyond the verified supplier and backup policy.

**Stop and recovery.** On cross-tenant exposure, unexplained debits, uncontrolled provisioning or lost accounting, disable the affected capability and pause rollout. Keep cleanup, reconciliation, cancellation and permitted support running. Capture safe operation references. Drain or quarantine affected workers, reconcile pending requests and correct eligible debits within the approved limit. Keep exceptions that require independent review frozen and visible. Restore the previous compatible image or verified backups in isolation. Never roll a financial ledger back over newer payment events. Resume with a small cohort after repeating the affected cases.

## Decision register

The Cloud Owner is responsible for the solo pilot. References to Finance, Operations, Product, Privacy, Platform, Runtime and Server identify areas of work, including in the linked contracts. Record the person, date, evidence and disposition at each gate. Development can proceed with fixtures. A missing approval blocks only the dependent release or external action.

| ID  | Work area and deadline                           | Default and required evidence                                                                                                                |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Server, before schema                            | Team payer, one named beneficiary, single writer and no seat transfer. Verify overlapping memberships and owner changes.                     |
| D2  | Cloud Owner, before admin access                 | One owner agreed on 24 December 2026. Verify MFA, revocation, recovery, audit, action limits and emergency stop with V3 fixtures.            |
| D3  | Runtime, before live customer inference          | Validate Flash alias, bounded Pi tools, abort, processing notice, reports and rate versions.                                                 |
| D4  | Platform, before production provider integration | Prove actual 2 vCPU / 4 GiB size, region acceptability, pinned template, cost, isolation, independent cutoff and verified cleanup.           |
| D5  | Cloud Owner, before invitations                  | Record cohort, capped grants, budget, abuse rules, support hours and alert destination. Test automatic stops during owner absence.           |
| D6  | Privacy and Operations, before external data     | Confirm jurisdictions, supplier processing terms, consent, export, retention, notification, backup and verified deletion.                    |
| D7  | Finance, before checkout                         | Confirm one authority, merchant eligibility, exact fee schedule, IDR pricing, tax and invoice treatment, reconciliation and disputes.        |
| D8a | Server and Finance, before CLOUD-1.4             | Freeze integer units, bucket order, tariff v1, expiries, loss treatment and pending deadlines in accounting fixtures.                        |
| D8b | Product and Finance, before sale                 | Validate Personal price, cash exposure, support cost, refund terms, retention burden and paid gate. Retest before enabling any deferred SKU. |
