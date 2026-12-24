# Ngertiin Cloud staging

This stack is for synthetic CLOUD-1 work on a dedicated host or developer machine. It runs one backend, the web client, an authenticated MongoDB replica set, Redis and RustFS. Only web ingress binds a host port, on loopback. The backend has internal networks only. No shared runtime, Docker socket, supplier worker, real checkout, email sender or operator login is configured.

## Reproduce the checks

Run at the repository root with Bun, installed workspace dependencies, Bash, OpenSSL and Docker Compose available.

```sh
bun deploy/cloud/inventory.ts
deploy/cloud/verify.sh
```

The inventory reports the required owner, team, authorization revision and router gate for each registered operation and the corresponding internal boundaries. The route-access test checks router drift. An inventory row does not certify a flow. The verification script starts disposable MongoDB and RustFS containers, uses three new databases, runs the two compatibility profiles and the Cloud integration scenarios, and removes its containers.

Use a private copy of the [supplier qualification worksheet](supplier-qualification.md) for a separately authorized disposable probe. Local checks neither contact a supplier nor fill the worksheet.

## Start a local drill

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

Backup stops web, backend and object writes and leaves them stopped. Restore uses a fresh project, rotated session and database secrets, an isolated network and global stop. It restores the Cloud, identity and transfer records needed for the drill and the object volume. It excludes access tickets, existing sessions, CLI credentials, OAuth state, Redis queues and runtime devices. No public listener or scheduler starts. It replays recovery twice, verifies the grant, reconstructed balances, held amount, capacity, pending command and object bytes, then removes only the restore project.

To resume the original stage, set `CLOUD_STOP=1`, pin the intended compatible release and run `./stage.sh up` and `./stage.sh check`. Reconcile outstanding commands before lifting the stop. For the default local project use `docker compose --env-file .env -f compose.yml down` to stop it while retaining its volumes. Real supplier inventory, independent runtime cutoffs, machine restore, paid rollback and operator approval remain separate release checks.
