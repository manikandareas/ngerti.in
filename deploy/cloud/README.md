# Ngertiin Cloud staging

This stack is for synthetic Cloud work on a dedicated host or developer machine. It runs one backend, the web client, an authenticated MongoDB replica set, Redis and RustFS. Only web ingress binds a host port, on loopback. The backend has internal networks only. No shared runtime, Docker socket, supplier worker, real checkout, email sender or operator login is configured.

## Reproduce the checks

Run at the repository root with Bun, installed workspace dependencies, Bash, OpenSSL and Docker Compose available.

```sh
bun deploy/cloud/inventory.ts
deploy/cloud/verify.sh
```

The inventory reports the required owner, team, authorization revision and router gate for each registered operation and the corresponding internal boundaries. The route-access test checks router drift. An inventory row does not certify a flow. The verification script starts disposable MongoDB and RustFS containers, uses fresh databases, checks the compatibility profiles, restores a billing snapshot under a global stop, exercises private Computer lifecycles and owner controls, then removes the containers.

Use a private copy of the [supplier qualification worksheet](supplier-qualification.md) for a separately authorized disposable probe. Local checks neither contact a supplier nor fill the worksheet. See the [Computer runbook](computer/README.md) for host preparation, the isolated probe, and the separate live configuration.

## Try Ngertiin Admin locally

From the repository root, with the same prerequisites, run `./deploy/cloud/admin-local.sh`. Pass a free loopback port as the first argument to override 3010. This builds `apps/admin`, starts a disposable MongoDB replica set, seeds a private run and a blocked Routine, and serves the dashboard at `http://127.0.0.1:3010`. It ignores the developer environment and uses simulated suppliers.

The terminal prints two private file paths. Use the password and enroll the Base32 `secret` in an authenticator (TOTP, SHA-1, six digits, 30 seconds). Keep the single-use `codes` offline. Each successful verification consumes a time step. Use a fresh code for the next sensitive change. Open Incidents, select the Routine reference and follow it to Users, Usage & credits and Cloud Computers. Press Ctrl-C in the terminal to delete the disposable database and credentials.

Waitlist opens first. Approve an application to reserve its trial, then follow delivery, account verification and workspace activation. In Users, select the current workspace membership. **Add usage** adds to the active period without changing its end date. Token amounts convert to whole AI credits at the displayed rate, rounded up. Computer time is metered in seconds.

**Unlimited** applies separately to AI and Computer time for the current period. It preserves the remaining finite balance. Reservations still require platform budget, and normal service stops, capacity and run limits apply. Switching back restores the saved balance. The Cloud summary marks an available unlimited meter with `unlimited: true`. Its numeric `available` is the saved balance. When present, `unlimitedSpent` is already included in both `included` and `spent`. Subtract it from each to calculate finite usage percentages.

## Private Cloud Owner process

The workspace and its ingress never serve Ngertiin Admin. Build the client with `(cd apps/admin && bun install --frozen-lockfile --ignore-scripts && bun run build)`. On an isolated host, give only the private process a protected environment file with the same Cloud flags, storage settings and budget as the backend, plus these settings.

- Set `NGERTIIN_CLOUD_OWNER_ID` to the 24-character lowercase hexadecimal ID of one existing verified internal user.
- Generate a separate 32-byte random key for `NGERTIIN_CLOUD_OWNER_MFA_KEY` and store it as 64 lowercase hexadecimal characters. Keep a protected backup separate from the database.
- Set `NGERTIIN_CLOUD_ADMIN_ORIGIN` to the exact private HTTPS origin, with a distinct hostname and no trailing slash. The listener binds to 127.0.0.1 on `NGERTIIN_CLOUD_ADMIN_PORT` (default 3010). Terminate TLS on a restricted private proxy, preserve Host and Origin and disable request body logging. Only non-production fixtures allow loopback HTTP.

To enable incident email, set `NGERTIIN_CLOUD_OWNER_ALERT_EMAIL` to the approved private destination in the admin process only, alongside `RESEND_API_KEY` and `NGERTIIN_EMAIL_FROM`. The private process can override its sender with `NGERTIIN_CLOUD_ALERT_FROM`. The application can set `NGERTIIN_AUTH_EMAIL_FROM` for sign-in codes and `NGERTIIN_CLOUD_NOTIFICATION_FROM` for Cloud notifications. All three default to `NGERTIIN_EMAIL_FROM`. Fixtures never start the sender. Only the incident kind and support reference leave the service. A provider acceptance is not a delivery receipt. Check the destination before inviting users. Reconcile uncertain deliveries manually, including after a restore.

Prepare a separate 16–256 character password in a private file. From a clean shell, run setup once with a new output path, transfer the factor and recovery codes to secure storage, then remove the plaintext files. Never put these values on the command line.

```sh
cd apps/server
umask 077
set -C
bun --env-file=/private/admin.env scripts/cloud-admin.ts setup < /private/password > /private/owner-setup.json
bun --env-file=/private/admin.env scripts/cloud-admin.ts serve
```

Sessions expire after 30 minutes idle or eight hours total. Lost-device recovery requires the owner password and an unused offline code. It revokes all sessions immediately. Confirm the new factor within ten minutes, save the replacement codes and sign in again. Recovery does not change workspace authentication.

Use an incident reference or `OPS-` followed by 4–12 digits for changes. A Personal grant is capped at 150 credits, 60 Computer hours and 31 days. A single linked correction can restore up to 10 credits or one Computer hour. Self-adjustments and exceptions requiring a second reviewer are disabled. Rotation writes a key-free job to `operator_rotation_requests` and links an incident. Only a secret manager acknowledgement for that job allows closure. The fixture has no live secret manager, provider key or email delivery. Restored jobs require reconciliation before any external dispatch.

If primary audit writes fail, use emergency sign-in to stop new work. The separate stop log, identity and controls still require a writable MongoDB replica set. Cleanup and settlement remain available. Restore audit writes, reconcile outstanding work and verify MFA again to reopen admission. Deployment switches still take precedence.

## Start a local workspace drill

```sh
docker build -f apps/server/Dockerfile -t ngertiin-cloud1-backend:local .
docker build -f deploy/compose/Web.Dockerfile -t ngertiin-cloud1-web:local .
cd deploy/cloud
./init.sh
./stage.sh preflight
./stage.sh up
./stage.sh check
./stage.sh inventory
```

On hosts with an active Docker Swarm, set `CLOUD_OVERLAY=1` for all staging commands to use separate internal overlay networks for data, objects and API traffic. The web port stays on the loopback bridge.

Keep the generated `.env` private. Initialization refuses to overwrite it. For a different instance, use a separate absolute `CLOUD_ENV_FILE`, unique `CLOUD_PROJECT`, distinct loopback port and non-overlapping private networks. The default network prefixes are `10.237.91` for the service and `10.237.92` for the restore. Set `CLOUD_NET` in the file and `CLOUD_RESTORE_NET` in the shell to override them.

Local tags are accepted only with reserved `.invalid` hosts. For a remote staging host pin both app images by digest, isolate the host from existing deployments, terminate TLS privately upstream and preserve each Host header. Route the workspace and upload hosts to the loopback ingress. The upload host accepts only signed transfer PUTs and CORS preflights. Keep the database, Redis, object admin API and executable workloads off public ingress. Credentials and buckets belong to this environment alone. The staging object service shares one synthetic credential across its three buckets. Use separately scoped credentials before handling external data.

## Flags and funding

Cloud is opt-in on an independent `multi_tenant` instance. The default stage has `CLOUD_STOP=1`. In this private drill only, set `CLOUD_STOP=0`, `CLOUD_ENROLLMENT=1` and `CLOUD_PROVISIONING=1` in the generated file, then run `./stage.sh up` again. `CLOUD_MANAGED_AI` gates simulated model admission separately. The backend rejects unqualified live suppliers and checkout. Every server-side switch uses the `NGERTIIN_CLOUD_` prefix. Changes take effect on restart.

On an empty stage run `./stage.sh fixture` once. It creates an isolated account and team, issues a manual grant, leaves one supplier command without a receipt, checks the authenticated summary and transfers one test file through the two ingress hosts. The probe intentionally leaves a 600-second reservation.

For additional synthetic accounts, `./stage.sh manual` reads one JSON object from stdin. Supply a unique idempotency key and reason code. Use staging IDs and replace the dates below with the intended UTC interval. The open operation returns the revision for the grant. The actor is always `staging`. Reuse the exact input to retry.

```json
{"action":"open","teamId":"<team>","contactId":"<active-admin>","key":"open-1","reason":"fixture"}
```

```json
{"action":"grant","teamId":"<team>","beneficiary":"<active-member>","revision":1,"sourceId":"batch-1","credits":100,"seconds":3600,"start":"2027-01-01T00:00:00Z","end":"2027-02-01T00:00:00Z","key":"grant-1","reason":"fixture"}
```

D1 and D8a are fixture defaults. Each team has one billing contact and at most one named beneficiary. Approval nominates a member. A separate grant supplies the actual allowances. Time and AI are separate. The Flash v1 tariff is measured in integer nano-USD with 10,000,000 per credit. An unresolved effect blocks replay. Missing evidence after 24 hours releases or expires the reservation and records a loss. A lost Computer still occupies capacity until its outcome is proven.

### Optional pilot budget

Configure the same UTC window in both processes. The default maximum is 31 days. For an approved extension, keep the original start, set the new end and include `extensionDays` (1–7 whole days) in the budget. This raises the maximum window length without resetting usage or changing the caps. Set `CLOUD_PILOT_BUDGET` in the Compose environment or `NGERTIIN_CLOUD_PILOT_BUDGET` when running directly. The example uses USD cents. Replace all dates, caps and reserves with the approved values.

```json
{"start":"2027-01-01T00:00:00Z","end":"2027-02-01T00:00:00Z","aiCents":3000,"computerCents":5000,"aiReserveCents":300,"computerReserveCents":500}
```

Set optional `computerUsageCents` to limit usage of prepaid credit independently of `computerCents`, which includes the plan minimum. Both calculations include the same reserve. Do not add them together. Deduct prior usage in the supplier workspace before setting the usage cap. Confirm remaining credit and overage settings with the supplier separately.

Estimates include all overlapping grants, restored usage, excess supplier costs, the Computer minimum and explicit reserves for reporting lag, transfer and cleanup. Either pool triggers a warning at 80%. At 95% or outside the window, new grants and provisioning stop. Existing commitments remain subject to their own limits. Grants must fit the window and both caps. Unconfigured budgets are allowed for fixtures only.

## Legacy billing ownership

`./stage.sh inventory` returns read-only counts of legacy markers, overlapping authorities, duplicate legacy Computer claims, Cloud accounts, manual periods and live allocations. It never queries a processor.

| Record or service | Existing owner and consumers | Cloud handling |
| --- | --- | --- |
| `teams.boxVcpuLimit` and `teams.billing` | External billing service, Box admission, free sweep and voice | Refuse grants when legacy markers exist. Ignore the vCPU limit for Cloud funding. Disable free and Docker sweeps and voice. |
| `NGERTIIN_BILLING_URL` and deployment Box keys | Box subscription, checkout and portal exchange | Reject configuration at startup. Block the old routes at ingress and backend. |
| Identity billing summary and usage reports | Compatibility projection, Box history and team token reports | Preserve self-hosted behavior. A displayed active flag never creates a Cloud allowance. |
| Legacy invoices, active subscriptions and customer references | External billing operator | Treat status as unknown. Keep cutover and payments disabled pending account-level reconciliation. |
| Cloud periods and journal | Internal synthetic writer and transaction-bound metering | Receipt, reason, revision, source and balanced entries share the transaction. The legacy admin API, bootstrap CLI and team archive migration cannot write them. |

## Backup and restore check

Use an unused absolute directory on private encrypted storage. Snapshot archives contain database and file data. The script verifies checksums and permissions. It does not encrypt archives or copy the environment file. Keep the environment keys separately.

```sh
./stage.sh backup /absolute/private/path/drill-01
./stage.sh restore-check /absolute/private/path/drill-01
```

Stop the separate owner process before a snapshot. Protect backups as sensitive data, including any sealed factors and credential hashes. Backup stops web, backend and object writes and leaves them stopped. Restore uses a fresh project, rotated session and database secrets, an isolated network and global stop. It restores the Cloud, identity and transfer records needed for the drill, the object volume, the two audit logs, rotation requests and operator change receipts. It excludes operator identity and authentication state, access tickets, existing sessions, CLI credentials, OAuth state, Redis queues and runtime devices. No public listener or scheduler starts. It replays recovery twice, verifies the grant, reconstructed balances, held amount, capacity, pending command and object bytes, then removes only the restore project.

To resume the original stage, set `CLOUD_STOP=1`, pin the intended compatible release and run `./stage.sh up` and `./stage.sh check`. Reconcile outstanding commands before lifting the stop. For the default local project use `docker compose --env-file .env -f compose.yml down` to stop it while retaining its volumes. Real supplier inventory, independent runtime cutoffs, machine restore, paid rollback and operator approval remain separate release checks.
