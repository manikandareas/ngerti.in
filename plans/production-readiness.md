# Ngertiin production readiness and release plan

Status: **P0, P1, and P2 complete (`P2.00`–`P2.10` verified locally; `P2.11` hosted Mintlify publication explicitly skipped/deferred by owner).** Candidate `bc8ac8646f85254ca3e7f759140d4a819f58d098` passed all hosted checks, clean packaging, the hosted desktop preview launch, draft release verification, and live single-host production deployment verification on `manik` (`145.79.12.17`, `https://demo.ngerti.in` / `https://files.ngerti.in`; dedicated incident owner waived for solo limited beta). The release is not publicly published; later phases (`P3`–`P4`) and the separate full lint quality-debt gate remain open. This plan follows the production readiness observation of 2026-12-05 at `e613d114`. A checked task means its acceptance criteria were verified on the applicable release candidate, not merely implemented.

## Release objective

A new user can discover Ngertiin, use its supported web access or developer desktop preview, sign in, connect a Computer and an AI provider, then complete a real Task. Verify independent desktop setup from a clean checkout; do not claim that an externally downloaded Mac installer has trusted distribution support. The operator can deploy, monitor, recover, and upgrade the service without losing user data or silently switching credentials, providers, or billing modes.

Deliver the first release as **Ngertiin 0.2.0 Beta** (confirm the version when cutting the release), initially for 5–10 invited users.

| Surface | First-release scope |
| --- | --- |
| Desktop | macOS Apple Silicon, macOS 14+; reproducible self-contained desktop build and developer preview, with source-based clean-device setup |
| Web | Companion workspace on the selected HTTPS deployment |
| Documentation | Independent Mintlify documentation project in `apps/docs/`; local evaluation before publication |
| Server | One explicitly supported deployment profile; MongoDB replica set, Redis, object storage, and required integrations |
| Computer | User-owned registered Mac; other supported Computer/CLI profiles only when separately verified |
| AI providers | Verified provider/account combinations; Codex is the primary release journey. Other exposed providers must have an honest compatibility and support status. |
| Self-hosting | Document and support the self-hosted deployment profile only after clean-host acceptance; do not describe the development stack as production. |

Non-goals: Apple Developer Program enrollment, Developer ID signing/notarization, trusted public macOS installer distribution, new product features, a standalone marketing landing page, Windows/Intel Mac/Linux desktop distribution, arbitrary Kubernetes/cloud platform parity, and high-availability infrastructure before demonstrated demand. Keep existing production behavior and repository-specific invariants; do not change license administration or widen agent permissions to make acceptance pass. Apple enrollment and trusted desktop distribution are explicitly deferred by the owner. Desktop artifacts are development previews, not notarized production installers; normal macOS protections must remain enabled. If the intended audience requires a normal downloadable Mac installation, that distribution milestone remains unavailable until the owner revisits it. Limited beta and public readiness apply only to verified supported access paths.

## Baseline and known gaps

| Observation on 2026-12-05 | Implication |
| --- | --- |
| Local API liveness, readiness, Redis health, and web returned HTTP 200; Tauri development workspace rendered. | Existing developer environment is usable, not proof of clean-device use. |
| Fresh server and web typechecks failed; the two latest [remote CI runs](https://github.com/manikandareas/ngerti.in/actions) had failed. | Release gate is not green. |
| Local main was 29 commits ahead of remote; GitHub reported zero releases. | Current local behavior has not been published as a versioned release. |
| Local installed desktop 0.2.0 was ad-hoc signed and failed Gatekeeper assessment; no current release bundle was found in the expected release output directory. | An installer suitable for distribution has not been established. |
| Web Dockerfile omits five configured Vite HTML build entrypoints. | Clean container build input mismatch. Compose configuration itself parsed with dummy values. |
| Five focused server tests and ten desktop packaging/profile tests passed. | Useful regression coverage, not complete product acceptance. |
| [Project Workspace acceptance](project-workspace.md) records 19/19 approved rows, including real native provider and GitHub journeys. | Prior scoped evidence can guide retesting; the release candidate still needs its own acceptance. |
| [Chromium eight-hour soak](../benchmark/results/soak-8h-window-job.json) completed; Tauri duration test stalled and failed. | Native long-duration reliability remains unverified. |
| No root product README or current public installation/operator guide was found. | A person unfamiliar with the repo cannot reliably onboard, operate, or troubleshoot it. |
| Developer disk was 96% full; a new full package/image build was not attempted. | Use a release runner with sufficient resources rather than treating this host as a clean build environment. |

## P0 — Release engineering

Tasks in this section unblock producing an immutable candidate. They can be executed independently where their inputs do not overlap.

Use standard GitHub-hosted runners for the existing public repository (free compute under the current GitHub Actions policy). Use Ubuntu for server/web, container and applicable runtime/CLI checks; use macOS ARM64 for native desktop checks and packaging. No paid or dedicated CI service is planned. Confirm actual disk/RAM/build duration on the standard runners before considering a different approved runner. Use concise artifact retention and GitHub Releases for versioned assets appropriate to the verified distribution scope. Keep physical-device and long-duration acceptance outside a single hosted CI job.

References: [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage), [standard runner specifications](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [Actions limits](https://docs.github.com/en/actions/reference/limits), [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).

### P0 candidate contract

| Surface | Candidate target / limit |
| --- | --- |
| Product release | `v0.2.0-beta.1` (first draft tag; desktop package version 0.2.0, display name Ngertiin, components retain their own versions) |
| Desktop | macOS 14+ / ARM64 local developer preview only; `Ngertiin.app`, stable bundle identifier and existing data/profile location; no Apple Developer membership; no trusted downloaded installer claim |
| Web | Production renderer with `index.html` as the sole root entry. Gallery, prototype, sidebar redesign and pixel-avatar preview pages remain development-only. |
| Server | Linux x86_64 container, single-host Compose deployment profile as P1 starting point; HTTPS public origin to be selected and verified in P1 |
| Hosted runtime | Codex image built from the same release checkout; other provider combinations remain available where supported but require separate native acceptance |
| CLI | Existing CLI/runtime host build path and validation; separate user-facing CLI distribution remains conditional on target acceptance |
| Publication | Manual GitHub Actions release workflow, standard runners, versioned image digests, verified developer preview archive and draft GitHub Release. No automatic deployment. |
| Evidence identity | Exact candidate `bc8ac8646f85254ca3e7f759140d4a819f58d098`; [all hosted checks passed](https://github.com/manikandareas/ngerti.in/actions/runs/47507835545). A modified local worktree is not an immutable release SHA. |


- [x] **P0.01 — Freeze the release contract and supported environment.** Record the selected deployment profile, supported OS/CPU, provider/account combinations, supported installation methods, and the production origin as an explicit P1 acceptance dependency. Inventory visible capabilities across web, desktop, CLI, and runtime; clearly label unsupported or unverified capabilities. Agree what the version means across components without forcing unrelated component versions to match.
  - Acceptance: a single release matrix identifies what an invited user may expect to work, what is experimental, and the exact candidate Git SHA.
- [x] **P0.02 — Restore static checks.** Resolve current server and web typecheck diagnostics, then run release correctness lint, typecheck, existing tests, and workspace build. Fix active correctness failures rather than disabling meaningful checks or changing unrelated product behavior. Include desktop Rust checks and runtime/CLI paths actually shipped. The owner explicitly split full style/structure lint into the separate quality-debt gate below.
  - Acceptance: all required correctness lint, typecheck, tests and builds pass from a clean checkout with locked dependencies; no stale generated assets or hidden developer state required. Full lint findings remain transparent and are not represented as green.
- [x] **P0.03 — Repair reproducible web and server packaging.** Align `deploy/compose/Web.Dockerfile` with actual production Vite inputs. Keep development-only design galleries out of the public artifact unless deliberately exposed. Verify server and selected runtime image build inputs, required resource files, dependencies, licenses, version metadata, and health endpoints.
  - Acceptance: clean build of the selected server, web, and runtime artifacts succeeds; the release renderer loads through the actual reverse proxy, including lazy chunks and deep links. Artifact contents match the intended release.
- [x] **P0.04 — Make CI enforce the release gate.** Update `.github/workflows/checks.yml` for the actual monorepo entrypoints. Split Ubuntu and macOS ARM64 jobs; run locked installs, lint, typecheck, focused runtime/CLI checks, tests and production web builds on push/PR as applicable. Run full image and desktop packaging on an authorized release workflow. Use path-aware checks where safe, dependency caching, bounded artifact retention, and cancellation of superseded runs. Keep credentials out of untrusted PR jobs.
  - Acceptance: a workflow on the exact candidate SHA passes; failed required checks prevent publishing. Previously failed remote workflows are not counted as current acceptance.
- [x] **P0.05 — Build self-contained desktop candidate.** Use `apps/desktop/scripts/package.ts` and existing resource verification. Include the correct renderer, OpenAB, bundled Node and adapter resources, local Computer support binaries, notices, and runtime dependencies. Ensure a release machine does not rely on the repo, development profile, host-installed Bun/Node, or build caches.
  - Acceptance: packaged application verifies, launches from outside the checkout with a clean profile, has the expected architecture and version, and provisions supported runtimes or reports actionable prerequisites.
- [x] **P0.06 — Package and verify the desktop developer preview.** Produce a versioned macOS ARM64 application bundle and archive, checksum, package identity, runtime manifest, and notices. Verify the archive contents and the locally built candidate outside the source tree. Clearly label the absence of Developer ID signing and notarization; do not present the archive as a trusted production installer.
  - Acceptance: the candidate artifact matches its manifest and checksum, and the independently built local package launches in the supported clean developer environment under normal macOS protections. Record Gatekeeper assessment and distribution limitations honestly. No Apple membership, notarization, or workaround for security protections is required by this task.
- [x] **P0.07 — Versioned release artifacts and publication workflow.** Generate a versioned release manifest, checksums, immutable artifact references, and release notes. Publish a draft/restricted candidate through an authorized release job that references the exact tested SHA and image digests. Use GitHub Releases as the versioned artifact and release-note channel. For any included CLI, verify its existing archive/checksum workflow on each supported target; Apple-dependent signing is out of scope for macOS CLI as well. Publish only assets and installation methods appropriate to verified support; label desktop developer previews accurately.
  - Acceptance: a released asset has the exact verified identity and checksum; the release page clearly differentiates supported access paths and developer previews. Previous versions remain available for documented recovery. No production publish or push without authorization.

## P1 — Production deployment, data, and safety

Complete before inviting external beta users. The selected profile can be a single-server deployment; high availability is not a prerequisite for a limited beta.

- [x] **P1.01 — Establish one production deployment profile.** Review the existing Compose, Helm, and Railway definitions and select one as the first supported path. Separate production from development settings, configure HTTPS and streaming proxy behavior, persistent service data, and required public object-storage access. Use production authentication and stable configuration instead of developer OTP logging. Document resource requirements, bootstrap, and environment variable ownership.
  - Acceptance: a clean server deploys the exact candidate from versioned artifacts; web, API, sign-in, streaming, and attachment upload/download work through the real HTTPS origins. No developer configuration is required.
- [x] **P1.02 — Verify production sign-in and invitation lifecycle.** Configure the chosen verified sign-in method (e.g. email OTP or supported OAuth), session persistence, sign-out, revocation, invitation acceptance, and clear account recovery/support flow.
  - Acceptance: two new users use their own real verified accounts on the deployed candidate; invalid/expired sign-in attempts are safely handled; restart, sign-out, and revocation behave correctly.
- [x] **P1.03 — Validate multi-user and execution-domain separation.** Recheck current API and product-tool grants for team, conversation, project, Computer, runtime, files, credentials, memory, and attachments. Use separate authorized execution domains for unrelated users. Confirm explicit sharing and revocation behavior without broadening grants.
  - Acceptance: the authorized two-user/two-organization matrix demonstrates private data and execution isolation, intended sharing, membership removal, grant revocation, and correct scoping after reconnect/restart. No public managed shared-runtime claim without verified isolation.
- [x] **P1.04 — Secure configuration and credential lifecycle.** Inventory application and integration secrets, configure persistent encryption/signing keys and least-privilege service accounts, verify production-safe defaults, access logging/redaction, and key rotation/revocation procedures. Run dependency and artifact security checks; disposition relevant findings before release.
  - Acceptance: secrets are not bundled, committed, or included in user-facing diagnostics; stored credentials remain usable after ordinary restart; deletion/revocation and recovery are verified. No unresolved critical release-blocking security issues.
- [x] **P1.05 — Harden runtime permissions and provider selection.** Verify Computer pairing, disconnect/reconnect, provider authentication, selected billing mode, permission choices, and user confirmation for consequential actions. Keep backend resource checks and existing native execution behavior; surface unsupported capabilities and expired credentials with actionable messages.
  - Acceptance: a newly registered Computer runs a real Task with the selected provider/account; permission denial or expired/unavailable provider does not silently change runtime, billing, or access scope.
- [x] **P1.06 — Backup, restore, and retention.** Create an operator backup schedule covering required database records, object storage, encryption keys, and operator configuration. Define ownership, storage protection, retention, and recovery objectives. Preserve the distinction between centrally owned data and files on user-owned Computers.
  - Acceptance: restore a real backup into an isolated environment and verify existing accounts, conversations, Goals/Routine, project associations, credentials, and attachment access. Document what cannot be restored centrally. Record observed recovery time and backup age.
- [x] **P1.07 — Upgrade and rollback rehearsal.** Test migration/startup compatibility and service shutdown/draining; validate client/server compatibility and preserve persisted state when updating. Prepare rollback or forward-recovery procedure, including cases where data changes make simple binary rollback unsafe.
  - Acceptance: a populated staging deployment upgrades to the candidate and retains data, settings, and working runtime connections; an intentionally interrupted update recovers without data loss or duplicate external actions.
- [x] **P1.08 — Observability and support operations.** Configure health alerts, bounded structured logs, error reporting, and actionable signals for database, Redis, storage, runtime availability, stuck runs, queue progress, and backup age. Establish an incident owner, support contact, and simple runbook.
  - Acceptance: an operator notices and identifies a controlled service failure without needing access to private conversation content; recovery and support escalation exercise succeeds.
- [x] **P1.09 — Document service and data responsibilities.** Record where sessions, credentials, files, project history, logs, and telemetry are stored and how users can disconnect, revoke, export, or remove their data where supported. Make limitations and service/support expectations accurate. Obtain any required user/operator policy and legal review separately.
  - Acceptance: public-facing data-handling and support information matches the actual deployment; opt-in telemetry and retention behavior are documented accurately.

## P2 — First-run experience and documentation

Documentation is a release requirement, not an afterthought. Use plain language, real screenshots when helpful, and verify each walkthrough against the applicable release candidate. Keep documentation small and avoid generating obsolete architecture inventories.

### Documentation platform: Mintlify

Adopt Mintlify as an independent documentation project in `apps/docs/`, deployed and maintained separately from the authenticated workspace in `apps/web/`. Keep the content in the same monorepo; use Mintlify directly rather than adding a custom frontend or separate Git repository. Mintlify supports a monorepo content subdirectory, Markdown/MDX, and configuration through `docs.json`.

- `apps/web/`: authenticated Ngertiin workspace with its existing application and backend lifecycle; do not merge public documentation or marketing routes into it.
- `apps/docs/`: public, independently previewed and deployed Mintlify site, with a branded documentation homepage introducing Ngertiin and linking to installation and guides.
- `apps/landing/`: reserved for a future independent marketing website when positioning and branding are ready. Do not scaffold or require it for this release. The documentation homepage and verified release download page cover initial discovery.

- **Visual direction:** use a built-in Mintlify theme, Ngertiin logo/colors, light/dark appearance, clear navigation and branded documentation homepage. Use Cards for entry points, Steps for onboarding, Tabs for genuinely different supported environments, annotated screenshots for UI workflows, and callouts for important limits. Prefer built-in components over custom CSS/JavaScript.
- **Information architecture:** Getting Started, Using Ngertiin, Computers & Providers, Self-hosting & Operations, and Developers. Keep a concise README as the repository entry point and link to the docs site.
- **Search and AI:** verify built-in documentation search. Keep content useful to readers and agents; trial Mintlify AI features only if available on the selected plan, with approved data-handling settings and grounded answers. Do not require a paid feature for beta release.
- **API reference:** evaluate OpenAPI-driven documentation separately if a supported public API is part of the release. Publish only the reviewed public contract, not the entire internal API inventory.
- **Publication boundary:** `apps/docs/` contains intentionally public material only. Keep plans, private evidence, credentials, internal instructions and user data outside the published content root. Review assets and site visibility before connecting the repository or launching a hosted preview.
- **Hosting:** use the provided site URL during evaluation. Choose an approved branded docs subdomain for the public release. Confirm the current Mintlify plan, entitlement, and cost before enabling paid functionality; no subscription or external publication without authorization.

References: [Mintlify monorepo setup](https://www.mintlify.com/library/mintlify-multiple-repos-monorepo), [Markdown/MDX and configuration](https://www.mintlify.com/library/publish-open-source-local-docs-on-mintlify), [visual layout guidance](https://www.mintlify.com/docs/guides/custom-layouts.md), [CI and previews](https://www.mintlify.com/library/mintlify-ci-cd-preview-deployments).

### Documentation and onboarding tasks

- [x] **P2.00 — Evaluate and bootstrap Mintlify locally.** Create `apps/docs/docs.json`, the navigation/content root, branded assets and a small real introduction/quickstart prototype. Use the current official CLI with a pinned version for reproducible validation. Preview the proposed theme and page structure before connecting the repository to the hosted service.
  - Acceptance: the site runs locally via `mint dev`; the homepage, sidebar, representative guide, mobile layout, light/dark appearance and navigation are inspected in a real browser. The visual direction fits Ngertiin; validation and internal links pass. No external deployment is required for this trial.

- [x] **P2.01 — Root product README.** Add `README.md` explaining what Ngertiin does, current release status, key use cases, supported systems, web access and verified release/source-build links, quick start, self-hosting status, documentation index, support/feedback, and existing license/notice references.
  - Acceptance: a repository visitor can understand the product and find a legitimate installation path in under two minutes. No instructions point to retired paths.
- [x] **P2.02 — Desktop developer setup and first-run guide.** Document supported macOS requirements, clean source build and package setup, web access, server selection, sign-in, onboarding, Computer readiness, provider connection, first Task, and troubleshooting denied OS permissions or missing prerequisites. State that a notarized downloadable Mac installer is not offered. Show the actual onboarding screens.
  - Acceptance: an independent developer completes the documented desktop setup and a new user completes the supported web onboarding flow without disabling security protections. Do not present a developer build as normal consumer installation.
- [x] **P2.03 — Provider and Computer setup guide.** Explain supported authentication/account modes, which credentials or subscription the user supplies, provider prerequisites, session status, supported computers, offline behavior, disconnect/revoke, and provider troubleshooting. Distinguish web workspace access from where agent code actually runs.
  - Acceptance: each advertised provider/Computer combination has verified setup steps, clear limitations, and instructions for recovering a failed connection.
- [x] **P2.04 — Core user guide.** Document Bots, Tasks, Inbox and input/approval, Project Workspaces (folders, branches, worktrees, files and diffs), delegation, Goals/Routine, and conversation recovery using a few real everyday workflows. Explain action permissions and which operations are consequential.
  - Acceptance: screenshots/examples match the candidate UI; a new user can complete the core workflows and understand how to stop, resume, and review agent work.
- [x] **P2.05 — Operator install and configuration guide.** Document the selected production deployment profile: prerequisites, resource/storage requirements, env variable descriptions (no real secrets), HTTPS/DNS, database/Redis/object storage, verified sign-in, runtime connection, health checks, and initial admin setup. Include the exact clean-host deployment commands proven in P1.01.
  - Acceptance: another operator can deploy a working service from the guide without depending on private developer knowledge.
- [x] **P2.06 — Operations, upgrade, and troubleshooting guide.** Document version compatibility, upgrade, backup/restore, incident diagnosis, health endpoints, logging, rollback, storage limits, provider/session problems, and support boundaries. Distinguish local development and production.
  - Acceptance: follow the guide in a staging recovery/upgrade rehearsal and correct any steps that do not work.
- [x] **P2.07 — Release notes, known limitations, and feedback.** Write concise release notes for the candidate, supported environment, changes, known issues, operational limits, and a feedback/support channel. Supply a versioned update/rebuild path for the supported release surfaces; trusted downloadable desktop updates remain deferred. Explain uninstall/logout and data preservation.
  - Acceptance: users know whether their environment is supported, how to update, and where to report a failure without exposing sensitive logs.
- [x] **P2.08 — Documentation verification and discovery.** Link the README to the Mintlify site and release artifacts. Run `mint validate` and `mint broken-links` from `apps/docs/` with the pinned CLI; check actual rendered navigation/search, exact command paths, screenshots, and terminology. Integrate the documentation checks with CI and separate public docs from private implementation evidence and internal notes.
  - Acceptance: an independent read-through and walkthrough find no broken onboarding path or stale release instruction.
- [x] **P2.09 — Developer and contributor quick start.** Document checkout, pinned toolchains and lockfiles, environment setup, local data services, the development launcher, component entrypoints, checks, and building from source. Explain how to use disposable test data and report an issue without leaking secrets. Keep this separate from normal user installation.
  - Acceptance: a developer on the supported build host can start the application and run the documented checks using a clean checkout and independent development configuration.
- [x] **P2.10 — Close first-run product gaps.** Review the actual fresh-profile onboarding before finalizing the guides. Fix missing transitions or confusing errors around selecting the server, signing in, pairing the Computer, configuring the selected provider, and sending the first prompt. Reuse existing UI and setup lifecycle; do not add a parallel onboarding system.
  - Acceptance: a new user can tell what is needed at each step, recover from an interrupted setup, and reach a completed Task unaided.
- [ ] **P2.11 — Connect and publish the Mintlify documentation site (skipped/deferred by owner for this milestone).** After the local trial and publication approval, connect the selected GitHub repository using the minimum necessary authorized access and set the content directory to `apps/docs/`. Select the deployment branch, review the plan and available preview/CI features, and configure the approved custom domain when ready. Keep Git as the source of truth for reviewed documentation changes. Preview locally and use PR preview deployments when supported by the selected plan.
  - Acceptance: the approved commit renders on the hosted docs site; the public pages, search, desktop/mobile navigation, assets, release links and canonical HTTPS URL work. A reviewed docs change follows the intended deployment workflow. No private material is accessible through the site.

Suggested Mintlify content structure (create files only when there is real content):

```text
README.md
apps/
  web/                 # Existing authenticated workspace
  docs/                # Independent Mintlify project
    docs.json
    index.mdx
    assets/
    getting-started/
      overview.mdx
      install.mdx
      first-task.mdx
    use-ngertiin/
      bots-and-tasks.mdx
      projects.mdx
      goals-and-routine.mdx
    computers-and-providers/
      connect-computer.mdx
      providers.mdx
    self-hosting/
      deployment.mdx
      operations.mdx
      troubleshooting.mdx
      data-and-privacy.mdx
    developers/
      development.mdx
    changelog.mdx
```

Group and split pages according to reader needs rather than duplicating content; use plain Markdown where MDX components are unnecessary. Keep version-specific release notes with the release and summarize them in the docs changelog without maintaining two conflicting histories. The present plan remains in `plans/` and is not part of the public documentation site.

## P3 — Release-candidate acceptance and limited beta

Run the tests below on the exact release candidate and supported access paths, with isolated test data, authorized provider accounts, and real supported devices. Do not count successful unit tests, development smoke, or historical acceptance as a new installation or production deployment.

- [ ] **P3.01 — Release verification matrix.** Consolidate existing focused tests and end-to-end scripts; select a small set of release-blocking journeys from the matrix below. Record expected outcomes, actual observations, version/SHA, OS, deployment origin, provider/account type, and unresolved gaps.
  - Acceptance: each required row passes on the candidate or is explicitly removed from the supported release scope; no unverified row represented as passed.
- [ ] **P3.02 — Clean-device developer setup and onboarding.** On a Mac without Ngertiin developer state, independently build the exact release source, package and launch it, create the private profile, sign in, connect a Computer/provider, grant only needed OS permissions, complete and retain a real Task, quit, and relaunch. Separately verify supported web access without a source checkout.
  - Acceptance: end-to-end developer setup on at least one independent supported Mac with documented prerequisites, and web onboarding with no build steps. Do not count source-build acceptance as trusted downloaded-installer acceptance.
- [ ] **P3.03 — Daily-use and interruption acceptance.** Exercise real browser/desktop navigation, concurrent Tasks, attachments, project review, approval/input, cancel, retry, ongoing run disconnect, restart, and account/session switching. Test safe failure for missing files, unavailable computers/providers, and low disk space.
  - Acceptance: core user data remains accessible; failures are visible and recoverable; no silent loss of messages, duplicate consequential actions, or incorrect workspace binding.
- [ ] **P3.04 — Performance and native stability.** Repeat the bounded conversation benchmark on the release renderer and complete a real native eight-hour session/soak with valid measurements. Check memory, startup, conversation switching, UI responsiveness, resource cleanup, and tracked background activity; separate fixture results from actual-provider workloads.
  - Acceptance: no crash, fatal/unrecoverable stall, or unexplained unbounded resource growth; native duration run reaches completion, not merely initial sampling. Establish an agreed baseline on the release target hardware.
- [ ] **P3.05 — Capacity for the invited cohort.** Run a representative 5–10-user workload in staging with independent execution domains. Observe simultaneous sign-in, streaming, attachment transfers, runtime reattachment and scheduler behavior, resource limits, storage growth, and service recovery.
  - Acceptance: workload completes reliably within the documented beta capacity; bottlenecks and safe capacity limits are recorded rather than claiming unrestricted scale.
- [ ] **P3.06 — Cut the limited beta.** Confirm the release matrix, verified artifacts and supported access paths, supported deployment, self-service documentation, backup/restore, safety gates, support owner, known limitations, and rollback plan. Publish only after explicit approval.
  - Acceptance: invited users can onboard through verified supported access paths; developer previews and deferred desktop distribution are disclosed; operator monitors usage and can withdraw the candidate if needed.
- [ ] **P3.07 — Observe beta usage and close blockers.** Collect feedback from 5–10 invited users completing real work over an agreed observation period (suggest one week). Triage regressions, onboarding failures, crashes, permission/data concerns, and operational issues. Fix release-blocking problems in versioned candidates and repeat affected journeys.
  - Acceptance: no unresolved critical data-loss, privacy, installation, or core-workflow blocker; document the limitations accepted for the next release.

### Minimum real-user acceptance matrix

| ID | Journey | Evidence required |
| --- | --- | --- |
| A01 | Clean-device setup | Verified source-build/packaging and clean Mac launch; supported web access; documented desktop distribution limitation |
| A02 | Sign in and join workspace | Real verified account; invitation/session/sign-out/revocation lifecycle |
| A03 | Register Computer and provider | New device connection, selected account and billing, real provider completion |
| A04 | Bot/Task conversation | Streaming, persisted history, input/approval, Stop and retry; real UI on desktop |
| A05 | File and attachment | Upload, access, download, permissions and retry without unintended duplication |
| A06 | Project workspace | Actual folder/repository, isolated worktree, real changes/diff, source checkout preserved |
| A07 | Goal/Routine and Inbox | Durable records, scheduled execution, actionable state and correct recovery |
| A08 | Recovery | Computer offline/reconnect, backend restart, interrupted run, clear state without inferred completion |
| A09 | Team and account boundaries | Authorized sharing, unrelated account isolation, revocation and correct execution scope |
| A10 | Update and data retention | Installed earlier version/profile and populated deployment upgraded with history/settings preserved |
| A11 | Backup and restore | Restored isolated deployment with account and attachment readback |
| A12 | Documentation and self-service | Independent new user and operator follow verified guides |

## P4 — Public production hardening

Only begin public launch after limited-beta evidence and explicit scope approval. A public production milestone applies only to verified supported access paths; trusted downloadable Mac distribution remains deferred.

- [ ] **P4.01 — Operational capacity and service objectives.** Define the intended user count/concurrency, availability and recovery targets, resource ceilings, abuse handling, alert thresholds, and capacity escalation based on beta observations. Increase deployment redundancy only when required.
  - Acceptance: repeat the realistic workload at the agreed public capacity; prove recovery within agreed limits and document remaining single points of failure.
- [ ] **P4.02 — Sustainable release updates and support.** Establish compatibility policy and rollback across release versions for the web deployment and verified developer desktop setup. Keep desktop source-build updates versioned and verifiable; do not introduce a public desktop updater or trusted downloadable distribution in this scope.
  - Acceptance: users of supported access paths can update or rebuild from the exact release source without losing account/profile data, and recover from a failed upgrade.
- [ ] **P4.03 — Review public security and privacy posture.** Repeat isolation/credential/access checks on deployed release candidate and complete agreed independent review, dependency triage, data deletion/export and support policy readiness.
  - Acceptance: no unresolved critical or high-severity risks that affect the advertised public use; accepted residual risks explicitly recorded.
- [ ] **P4.04 — Public release and documentation discoverability.** Deliver a maintained download path through the documentation homepage and verified public release page (a separate marketing site remains deferred), current Mintlify user/operator guides on the approved public docs origin, supported platforms, release notes, trust indicators, feedback/support route, and deployment status communication.
  - Acceptance: public visitor reaches a verified supported access path or versioned source release and completes the applicable onboarding path; release and operator owner sign off on rollout and rollback.
- [ ] **P4.05 — Post-release maintenance.** Establish ownership and cadence for security updates, dependency refresh, backup verification, incident reviews, release notes, and documentation drift.
  - Acceptance: one maintenance/update cycle is rehearsed or completed with versioned artifacts and preserved user data.

## Execution order and gates

| Step | Depends on | Deliverable / decision |
| --- | --- | --- |
| 1. Release foundation | P0.01 | Green checks, correct clean builds, reproducible candidate (P0.02–P0.05) |
| 2. Packaging and release | Step 1 | Verified developer preview artifact and candidate release job (P0.06–P0.07); trusted macOS installer deferred |
| 3. Supported deployment | Step 1 | Working HTTPS deployment, data safety, recovery, monitoring (P1) |
| 4. Public-facing docs | P2.00 local trial can start immediately; Steps 2–3 for final verification | Independent branded Mintlify site in `apps/docs/` with verified self-service installation and operation guides (P2) |
| 5. Limited beta | Steps 2–4 | Release-candidate journeys pass, private beta published with explicit approval (P3.01–P3.06) |
| 6. Public production | Observed beta, P3.07 | Public-hardening phase verified (P4); explicit go/no-go |

**Private beta go/no-go:** verified applicable release artifacts/access paths, green required checks, actual production-like server, real new-device and separate-user acceptance, verified backup/restore, documentation, and operator support. Beta desktop access is a developer preview, not trusted downloaded-installer distribution. Missing any mandatory gate means no-go, regardless of feature count.

**Public production go/no-go:** all beta blockers resolved, intended public capacity and security/privacy acceptance verified, release/update/recovery maintenance ready, documentation and public distribution accurate for supported access paths. Do not advertise a consumer-ready downloaded macOS installer while trusted distribution remains deferred.

## Evidence and progress tracking

For each task, record candidate SHA/version, environment, commands or journey performed, outcome, and evidence location. Tests must state whether they use mocks, fixtures, actual API/host, actual provider, real external integration, or shipped installer. A deployment or external provider action requires its own authorization; preserve live user data and unrelated work.

Use the existing plan style: append dated evidence summaries here as implementation proceeds. Keep raw logs, screenshots, credentials, and test-only state in approved private evidence locations; never commit credentials or private conversation contents. Do not mark a milestone complete based solely on source inspection.

| Date | Candidate | Task / evidence | Outcome |
| --- | --- | --- | --- |
| 2026-12-05 | `e613d114` | Initial read-only readiness observation | Release gaps identified; all implementation tasks remain open |

### 2026-12-05 — P0 implementation and local verification

Candidate base: `9734a257`, with uncommitted P0 changes. The manifest intentionally records `dirty: true`; this is a local developer preview, not an immutable published release.

| Task | Observed status |
| --- | --- |
| P0.01 | Candidate contract recorded above. Production server origin and clean release SHA remain pending. |
| P0.02 | Server and web typechecks passed; desktop TS, formatting and Biome checks passed. Desktop Bun tests: 14/14. Focused affected web tests: 4/4. CLI installer fixtures passed. Full server suite using Bun 1.4.3: 4,961 passed, 132 skipped, 87 failed. Exact pre-change HEAD worktree: 4,956 passed, 132 skipped, 92 failed; no current-only failing test names. The baseline includes timing-sensitive failures; do not equate the difference with five fixes. Full renderer test runner stopped at its first failing batch (186 passed, 34 failed, mainly legacy Electron authentication tests); this is not the full web suite result. Initial local runtime suite on macOS produced 240 passed, 21 failed, 5 skipped, including GNU/Linux-only shell behavior and removed release-workflow references; the updated release-wiring subset passed 15/15. Full lint was interrupted by the macOS memory guard; native Rust Clippy/full Rust tests and Linux runtime/CLI acceptance remain pending. The release gate is still red. |
| P0.03 | Production Vite entry restricted to index; bundle generation rejects prototype module/HTML leakage. Local web build and ARM64 backend/web Docker builds succeeded, with the web image rebuilt from a tracked-source-only context. Actual Caddy product index, deep link, JS asset, and sole root HTML passed. The first root-context web build hit an unrelated local ignored-file xattr permission error. Codex runtime build now consumes the same-checkout CLI agent archive with checksum verification; the selected Linux runtime image build still needs execution. Targeted release/runtime wiring tests: 15/15. |
| P0.04 | Standard Ubuntu and macOS ARM64 checks and manual draft release workflow implemented; actionlint 1.7.12 passed. GitHub-hosted execution has not occurred. |
| P0.05 | Native release build with locked Cargo dependencies succeeded. Bundle resources fully verified; the packaged Node 22.23.5 and OpenAB 0.10.0 binaries launched. A copy outside the checkout launched a fresh-profile welcome screen and showed the application/menu name Ngertiin in actual native computer use. Separate physical Computer/provider acceptance remains P3. |
| P0.06 | Local developer preview verified: `Ngertiin.app` (macOS ARM64, version 0.2.0, unchanged bundle identifier), ZIP with only the new product app, SHA-256, manifest, and archive extraction/resource comparison. Legacy application-filename replacement and rollback regression passed; retain the original private data directory. Ad-hoc signature, no Developer ID/notarization; Gatekeeper assessment did not pass. This check is confined to the local developer preview and must be repeated on the clean release candidate. |
| P0.07 | Versioned developer preview archive, manifest and checksums generated locally (release archive contains `Ngertiin.app` plus ZIP resource metadata only); workflow guards manual main-branch beta tags, requires checks and matching image digests before creating a draft release. No push, remote CI, image registry publication or GitHub Release creation performed. |

- Prototype pages remain available through Vite development serving (seven existing preview URLs returned HTTP 200); production output and `Ngertiin.app/Contents/Resources/web` contain only `index.html` as a root HTML entry. The product's nested first-launch intro remains intact. The build rejects gallery/prototype module references, including future gallery-prefixed directories. Development files were not removed.
- Local artifact: `.dev/release-preview/Ngertiin-0.2.0-darwin-arm64-developer-preview.zip` (about 83 MiB), with `desktop-preview.json` and matching checksum file. This is not a trusted public-download installer.
- Retained local evidence: `.dev/release-p0/` (build, checks, comparison, packaging and runtime logs). Native/provider, repository-wide checks, selected Linux image build and hosted release publication remain separate gates.

### 2026-12-05 — P0 legacy-test cleanup and full local recheck

Candidate base: `9734a257`, plus the scoped P0 changes. Raw evidence is retained under the ignored `.dev/release-p0/` directory.

| Gate | Observed result |
| --- | --- |
| Server tests | Bun 1.4.3, `bun --no-env-file --smol test`: 5,023 passed, 132 skipped, 0 failed (701 files). |
| Web/retained host tests | Node 24.18.0 and Bun 1.4.3, all batches, 3,472 passed, 4 skipped, 0 failed. Retired Electron-only authentication, hosted-service and IPC tests were removed; retained shared worker and renderer contracts remain tested. The current workspace Box transport replaces obsolete IPC assertions. |
| Typechecks | Server and web typechecks passed. The renderer production build passed; `index.html` is the sole root HTML entry and prototype/gallery leakage is rejected by the build. |
| Native desktop | The pinned Rust 1.99.0 native suite passed (31 passed, 2 ignored) and desktop Bun tests passed (14/14). Biome formatting, rustfmt and Clippy passed (warnings from the existing non-null fixture assertions and archive style remain informational). |
| Runtime | Node 24.18.0 on Linux ARM64 (unprivileged fixture user, jq installed): 271 passed, 4 skipped, 0 failed. This is not the selected Linux AMD64 image build. CLI bootstrap installer fixtures passed. |
| Lint | The macOS memory guard stopped the full server lint; a Linux check using macOS-installed dependencies could not load the platform-specific resolver. Full clean-checkout lint and runtime/CLI image validation are enforced by the hosted workflow, not treated as passed on this basis. |
| Packaging | The production renderer rebuilt successfully. Previous developer-preview archive checksum and native launch evidence remain valid for that local artifact only; the final candidate needs a fresh build and archive on the release runner. |

Legacy source guards were updated to the current product contract: native semantic form controls have a visible keyboard-focus fallback, and partial locale catalogs use the existing English fallback while preserving authored translations and interpolation placeholders. Complete localization is not claimed. No test is removed solely to hide an active runtime, authentication, access-control or conversation failure.

The owner authorized pushing a scoped candidate to GitHub for CI and creating a draft release only after the required checks are green. The gallery icon exploration remains outside the candidate. P0 acceptance stays open until the hosted checks, selected runtime image and verified developer-preview draft artifacts are complete.

### 2026-12-05 — First hosted candidate check

Candidate `bfe64fc7451fffa71da4043f4a06c0fc706af841` was pushed to `release/p0-beta.1` with owner authorization. [GitHub Actions run 47502935019](https://github.com/manikandareas/ngerti.in/actions/runs/47502935019) completed: desktop checks passed on hosted macOS; Linux runtime tests (272 passed, 3 skipped) and Rust CLI tests (59 passed) passed. The CLI installer fixture failed because zsh was not installed on the runner. Server lint reported 1,769 errors and web lint 1,240 errors, including 2,728 potentially auto-fixable findings; the chained steps did not run typecheck/tests/build after lint failed. These are release blockers, not a successful gate. The follow-up workflow installs required shell prerequisites and runs independent checks after an earlier failure without suppressing the job's failure status. No draft release has been created.

### 2026-12-05 — Owner-approved split of release correctness and repository quality debt

The second hosted candidate, `cf5dba20577d836abb61e514af2e2c6ae4081484`, [run 47503469509](https://github.com/manikandareas/ngerti.in/actions/runs/47503469509), passed the separate server and web typechecks and complete test suites, including the Linux web image build. Hosted desktop and runtime/CLI jobs passed, including the installer fixture after adding zsh. Only the existing full lint jobs were red.

The owner explicitly chose to keep **active correctness lint mandatory for P0**, while moving style/structure cleanup into a separate repository quality gate. `scripts/release-lint.mjs` runs the original ESLint configuration and partitions its errors: unknown rules and fatal/parsing failures always block, as do all non-deferred correctness findings. The explicit style/structure/React compiler advisory list and development-only prototype paths are reported separately, and a few reviewed false positives are limited to known files/rules/counts (e.g. intentional control-character validators, negative script-URL fixtures, and existing receiver-independent bridge contracts). This does not suppress the original full lint command. The report artifacts retain exact file/rule/message for each debt and audited finding. New correctness errors cannot pass through a generic allowance. A classifier regression test verifies this.

**Separate quality-debt gate (before public production):** restore the original full lint commands to green, including deferred formatting, file-size, UI primitive consistency and structural diagnostics. Use the hosted report as the priority ledger. Do not conflate the release correctness gate with full repository lint or claim that all lint debt is resolved.

Candidate `d6a3b92ba9a26fd6fd021a52a6ef6e96eb0cd8ed`, [run 47504375621](https://github.com/manikandreas/ngerti.in/actions/runs/47504375621), passed all four complete test suites, desktop/runtime/CLI jobs and renderer build. The new lint reports isolated one mandatory correctness error in each of server and renderer (1,722 server and 1,203 web style/structure findings, plus 21 and 9 audited exceptions). The server also exposed a TypeScript closure-narrowing error. The follow-up binds the native checkpoint callback explicitly, handles the undefined billing response discriminator, and declares the receiver-independent desktop icon bridge method. Focused server tests and the rerun server typecheck passed; the exact next candidate must pass hosted checks.

Candidate `fc0ff779e2e33b923a1b8fcc84deb9f31dd656b1`, [run 47505066227](https://github.com/manikandareas/ngerti.in/actions/runs/47505066227), passed both correctness lint gates and typechecks, the entire web job, macOS desktop and Linux runtime/CLI jobs. Server tests exposed order-dependent module mocks and cached Hono route middleware/error handlers (38 failures in invitations, personal credentials and avatar fixtures; earlier candidates passed the same tests). The follow-up uses Bun's pinned per-file isolation in both developer and hosted server commands, with two isolated CI workers. It uses the production error handler in the avatar fixture; all 70 tests in the three affected files passed in isolation. The complete isolated hosted suite must still pass before publication.

Candidate `380b398aae308e1ca7df447e7fe13b4d9c248fd7` passed [all four hosted checks](https://github.com/manikandareas/ngerti.in/actions/runs/47505765700), including isolated server tests (Linux: 5,045 passed, 110 skipped, 0 failed) and both correctness lint gates (0 blocking errors). The owner-authorized fast-forward of main and [draft workflow 47506596471](https://github.com/manikandareas/ngerti.in/actions/runs/47506596471) rechecked the exact SHA successfully but stopped in desktop packaging on the hosted Swift compiler's expression type-check limit in the macOS screen host. No images or draft were published. The follow-up splits the byte-identical frame assembly into typed sequential appends (local optimized Swift compile passed), adds that compile to required macOS checks, and requires a successful hosted checks run on the exact release SHA before packaging instead of repeating already-green checks.

### 2026-12-05 — Clean promoted release candidate

Candidate `bc8ac8646f85254ca3e7f759140d4a819f58d098` passed [all four hosted jobs](https://github.com/manikandareas/ngerti.in/actions/runs/47507835545) and was fast-forwarded to `main` with owner authorization. Server: 5,045 passed, 110 skipped, 0 failed. Web: 3,472 passed, 5 skipped, 0 failed. Linux runtime: 272 passed, 3 skipped, 0 failed. Rust CLI: 59 passed, 0 failed; CLI installer fixtures passed. macOS desktop: 31 Rust tests passed, 2 ignored, 14 Bun tests passed, 0 failures; locked build checks, Clippy and optimized Swift screen-host compile passed. Both release correctness lint gates passed with 0 blocking errors; deferred server/web findings are 1,722/1,203, audited exceptions 21/9, warnings 8,830/5,240. Full lint remains a separate quality-debt gate.

[Release workflow 47508498356](https://github.com/manikandareas/ngerti.in/actions/runs/47508498356) verified the exact checked SHA and produced a clean macOS ARM64 developer preview plus the backend and web images. The downloaded ZIP checksum `913856c1a610463da86d28b1ce6b757ff15a08105dc8ed999f8e88be24262d89` matched its hosted manifest. An extracted copy outside the checkout launched via macOS with an empty private profile; native accessibility confirmed the Ngertiin welcome screen and menu name, and the packaged Node 22.23.5 and OpenAB 0.10.0 executables run. The renderer archive contains only `index.html` as a root HTML page (no development gallery, prototype or redesign). The package has a linker-level ad-hoc executable signature, not a sealed Developer ID bundle; macOS signature and Gatekeeper assessment did not pass. No protection was disabled, and trusted downloaded installation remains explicitly out of scope.

The exact hosted Linux/amd64 web image was independently pulled by digest `sha256:50f45d459635e5cdf24d6676333c77402baa810834287199e5125c9c883baf2b`; its revision label matches the candidate SHA. Actual Caddy returned HTTP 200 for the index, workspace deep link, 12 imported hashed JS/CSS assets and a lazy project terminal chunk. `/srv/web` contains only `index.html` at the root and no development gallery/prototype/redesign root entries. The backend and Codex runtime image builds and versioned image publication passed.

The [release workflow](https://github.com/manikandareas/ngerti.in/actions/runs/47508498356) completed successfully across validation, desktop, all three image jobs and draft creation. [Ngertiin v0.2.0-beta.1](https://github.com/manikandareas/ngerti.in/releases/tag/untagged-a9a986b9d3efc00a1948) is a **draft prerelease** targeting the exact candidate commit. The GitHub release asset digest matches the independently checked desktop ZIP, and the downloaded draft manifest and checksum match the hosted artifacts. Its manifest records:

| Artifact | Immutable SHA-256 |
| --- | --- |
| Backend image | `be824020cfd9ea997158a0c675fc632802571261140239be066264661c43864c` |
| Web image | `50f45d459635e5cdf24d6676333c77402baa810834287199e5125c9c883baf2b` |
| Codex runtime image | `342eb204090f43bbf044e51cdfd564d103a855307b98f609a06cf1d33b0e5800` |
| macOS ARM64 developer preview ZIP | `913856c1a610463da86d28b1ce6b757ff15a08105dc8ed999f8e88be24262d89` |
| Release manifest | `0bdc5a5469c6e701753141d0b30749d5ab9f7d083215978151f51264be0e4879` |

All seven P0 acceptance tasks are closed within their developer-preview scope. The draft was not publicly published; no production service was deployed, no verified fresh-device/provider journey is claimed, and no Apple Developer signing/notarization was introduced. The selected HTTPS origin/production deployment, user-facing documentation, real Computer/provider acceptance, full lint quality-debt gate and other later phase tasks remain open.

### 2026-12-06 — P1 single-host production deployment and live verification

Deployed candidate: `bc8ac8646f85254ca3e7f759140d4a819f58d098` (`v0.2.0-beta.1` immutable GHCR digests) on Linux x86_64 host `manik` (`145.79.12.17`, 8 vCPU, 31 GiB RAM, Ubuntu 6.8, Docker 29.4.2 / Compose v5.1.3) at `https://demo.ngerti.in` (app/API) and `https://files.ngerti.in` (RustFS S3) behind the host's existing Traefik + Let's Encrypt edge proxy (`deploy/production/docker-compose.yml` + `docker-compose.traefik.yml`). Standalone Caddyfile and proxy Caddyfile both passed `caddy:2.10.2-alpine` validation; local Compose config validation passed for standalone, Traefik overlay, and opt-in `single-owner-runtime` profiles.

| Task | Observed verification result |
| --- | --- |
| P1.01 | All 5 production containers (`mongo` rs0 + keyfile auth, `redis` `--requirepass` + AOF, `rustfs` 3 buckets, `backend` `NODE_ENV=production`, `web`) healthy on pinned P0 digests. Real browser verified `https://demo.ngerti.in/` and `/teams` deep link (HTTP 200, TLS valid, 0 console/asset errors); `/health/ready`, `/health/redis`, Composio catalog, HTTPS SSE streaming (`19` frames), and presigned upload/download + CORS (Web + Tauri loopback origins) on `https://files.ngerti.in` passed. |
| P1.02 | Two real verified accounts (`vitoandareas15@gmail.com`, `milkteaxx1@gmail.com`) authenticated via Resend Email OTP (`Ngertiin <noreply@ngerti.in>`); 0 dev OTP codes logged. Malformed email (`400`), bogus OTP (`400`), and OTP replay (`400`) rejected. Team invitation sent (`emailSent: true`) and accepted; sessions survived backend restart; User B sign-out (`DELETE /auth/sessions/current`) immediately revoked token (`401`). |
| P1.03 | Live 2-user / 2-org matrix verified cross-org denial (`403`/`404`) across team, members, runtimes, file transfers, triggers, devices, and conversations. Explicit `EDITOR` invitation sharing worked while admin-only routes returned `403`. Member removal immediately revoked Team A access and remained revoked across backend restart. Both Mac Computer and opt-in VPS `single-owner-runtime` were isolated from User B (`403`/`404`); `single-owner-runtime` was stopped and removed afterward so multi-user production runs no shared runtime. |
| P1.04 | Added fail-fast `assertProductionConfig` (`apps/server/src/lib/production-config-guard.ts`) and production lock on `OUTBOUND_ALLOW_PRIVATE_HOSTS` (`29/29` focused server tests, `tsc --noEmit`, `0` ESLint errors/warnings on new files; ready for next candidate build). Verified live ES256 JWKS (`/internal/.well-known/jwks.json`), plaintext external `ws://` rejection (`422`), `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` credential persistence across restart/restore, mode-`0600` `.env`, and repo secret scan (`0` production secrets). Dependency audit dispositioned (`bun audit` / `pnpm audit --prod`): `cross-spawn@7.0.6` is Windows-only (not applicable on Linux container); `follow-redirects@1.16.1` (Volcengine), `ws@8.21.0` (`socket.io-client` / unused web k8s client), and `zod@3.25.76` (major v4 upgrade) tracked with 0 Linux-applicable critical blockers. |
| P1.05 | Packaged Mac Computer (`Ngertiin.app` local-runtime `node` + `host.mjs` + `openab`) paired via one-time join token to `https://demo.ngerti.in`. Real Codex Task completed (`P1_CODEX_OK`, `19` SSE frames in `10.9s`, `plan_type: prolite`). Unauthenticated `claude-code` failed explicitly (`409 runtime_login_required`) without silent switch. Disconnected Mac failed explicitly (`409 runtime_offline`) without fallback and reconnected cleanly with persisted device credential. Opt-in VPS `single-owner-runtime` also verified over private `*.svc` network and removed afterward. |
| P1.06 | Fixed `mongorestore` (`admin.system.users` + `--oplogReplay`) during live drill: `backup.sh` now dumps application DB (`--db=ngertiin`) + RustFS `/data` with `SHA256SUMS` and `manifest.json` (excluding `.env` keys). Isolated restore drill (`restore-verify.sh` into `ngertiin-restore-verify` on `127.0.0.1:18089`) completed in **41s** RTO, verifying `/auth/me`, real Codex conversation (`P1_CODEX_OK`), encrypted runtime record, and exact attachment bytes. Daily `03:00 UTC` backup cron installed on `manik` (14-day retention). Off-host backup replication and optional `BACKUP_PASSPHRASE_FILE` remain operator setup items before inviting external users. |
| P1.07 | Rehearsed graceful `backend` recreate (`--force-recreate`, `stop_grace_period: 45s`) and interrupted `SIGKILL` recovery on populated `manik` stack; persisted sessions, Codex conversation history, and encrypted runtime connection remained intact. Upgrade/rollback/forward-recovery documented in `deploy/production/README.md`; cross-version digest upgrade (`v0.2.0-beta.1` → `v0.2.0-beta.2`) will be exercised when promoting the next candidate. |
| P1.08 | Implemented `deploy/production/healthcheck.sh` (web, `/health/ready`, `/health/redis`, RustFS, container states, disk pressure, backup age, count-only stuck-turn/unhandled-rejection log checks, optional `ALERT_WEBHOOK_URL`), bounded `20m × 5` container logs, 5-minute monitoring cron on `manik`, and minimal incident runbook in `deploy/production/README.md`. Controlled Redis pause fault detected (`FAULT_EXIT_CODE=1`, redis unreachable/unhealthy) without accessing private chat content and recovered cleanly (`PASS`). Dedicated incident owner explicitly waived by owner for solo-operated limited beta; GitHub Issues designated as beta feedback/support channel. |
| P1.09 | Published accurate deployment data & responsibility map in `deploy/production/DATA-AND-RESPONSIBILITIES.md` (control-plane MongoDB/RustFS vs user-owned Mac storage, backup/retention boundaries, opt-in telemetry off by default, session/device/account revocation controls, beta limitations, and support channel). Formal legal/privacy review remains separate before public launch (`P4`). |

### 2026-12-06 — P2 Mintlify documentation, README, CI checks, and first-run onboarding fixes

Implemented and locally verified `P2.00`–`P2.10` on top of P1 commit `e72d2887`. External hosted Mintlify connection (`P2.11`) remains open awaiting explicit publication approval.

| Task | Observed verification result |
| --- | --- |
| P2.00 & P2.08 | Created independent Mintlify project in `apps/docs/` (`docs.json`, `package.json` pinned to `mint@4.3.137`, branded SVG/PNG assets in `apps/docs/assets/`, 15 MDX guides across 5 navigation groups). Under Node `24.18.0`, `npm run validate` passed (`success build passed`, `success validation passed`) and `npm run broken-links` passed (`success no broken links found`). Inspected live local `mint dev` (`http://localhost:3333`) in a real browser: desktop homepage (1280×800), light/dark logo & theme toggle, `/getting-started/install` (Warning callout, Tabs switching, embedded `/assets/sign-in-screen.png`), `/self-hosting/deployment` (table, Standalone & Traefik tabs, code blocks), and mobile responsive layout (390×844, 0 horizontal overflow, drawer open) all passed with 0 broken images and 0 console/network errors. Added `docs` validation job to `.github/workflows/checks.yml`. Private plans remain outside `apps/docs/`. |
| P2.01 | Added root `README.md` covering product overview, `0.2.0 Beta` scope, honest macOS developer-preview notice, quick start (web, source desktop build, Linux VPS self-hosting), links to `apps/docs/`, GitHub Releases/Issues, and `LICENSE`/`NOTICE`. Automated relative-link check passed (`README_LINKS_OK`). |
| P2.02–P2.07, P2.09 | Wrote grounded guides matching verified P0/P1 behavior: `getting-started/{overview,install,first-task}.mdx`, `use-ngertiin/{bots-and-tasks,projects,goals-and-routine}.mdx`, `computers-and-providers/{connect-computer,providers}.mdx`, `self-hosting/{deployment,operations,troubleshooting,data-and-privacy}.mdx`, `developers/development.mdx`, and `changelog.mdx`. |
| P2.10 | Audited fresh-profile server selection & sign-in UX (`LoginView.tsx`, `LoginApiEndpoint.tsx`). Added `apps/web/src/views/serverEndpoint.ts` (auto-normalizes bare public hostnames to `https://` and bare loopback to `http://`, rejects unsupported schemes/credentials, safe host formatting), fixed missing `onNeedsServer(false)` transition on save, replaced dev loopback placeholder with `https://demo.ngerti.in`, and added contextual fresh-profile server setup copy. Verified `serverEndpoint.test.ts` (4/4), `src/i18n/*.test.ts` (12/12), `pnpm run typecheck` (`tsc -b --noEmit`), and ESLint on new files (0 errors, 0 warnings). |
| P2.11 | Explicitly skipped/deferred by owner (`apps/docs/` remains ready to connect to Mintlify whenever external publication is approved). |
