# Private Computer operations

Keep live provisioning off until the [qualification worksheet](../supplier-qualification.md) has a reviewed result for this environment. The staging Compose file forces fixtures. Never put supplier credentials, a login session or a joined identity into the base image.

## Local verification

From the repository root, use Bun, Node and a Docker engine with the local MongoDB and RustFS test images.

```sh
bash deploy/cloud/verify.sh
node --test deploy/cloud/computer/stage-computer.test.mjs
```

The first command exercises the service, concurrent admission, receipts, revocation, recovery, billing restore and cleanup with a simulated supplier. The second tests the stager and shell checks with synthetic archives and stubbed system tools. The Pi round-trip in [pi-probe.mjs](../qualification/pi-probe.mjs) can also run locally with Pi 1.8.0 in PATH. It uses temporary state and a loopback model.

## Prepare the snapshot

Use a clean Linux builder matching the target architecture. Keep the CLI and runtime archives from one reviewed application revision. On that builder run `apps/cli/scripts/build-release.sh` with `NGERTIIN_CLI_RELEASE_DIR` set to an empty output location. The release directory must contain the CLI tarball for this architecture and the matching `ngertiin-agent-linux-*.tar.gz` including the ACP-enabled OpenAB build.

Obtain the matching official Node.js Linux tar.gz and verify its publisher checksum. Use Node 22.19 or newer. In a separate empty directory on the target architecture prepare Pi and retain the reviewed dependency lock for rebuilds.

```sh
npm install --prefix "$PI_BUILD" --ignore-scripts --omit=dev @earendil-works/pi-coding-agent@1.8.0
tar -czf "$VETTED/pi.tar.gz" -C "$PI_BUILD" node_modules
```

Keep a reviewed SHA256SUMS file with one checksum per archive, using bare filenames. Include all four inputs. Run the offline stager from the same checkout, using its actual CLI version and a fresh destination. Both `linux-x64` and `linux-arm64` are supported.

```sh
version=$(sed -n 's/^version = "\([0-9.]*\)"$/\1/p' apps/cli/Cargo.toml | head -n 1)
node deploy/cloud/computer/stage-computer.mjs \
  --platform linux-x64 --runtime-version "$version" \
  --release "$NGERTIIN_CLI_RELEASE_DIR/$version" \
  --node "$VETTED/node.tar.gz" --pi "$VETTED/pi.tar.gz" \
  --sums "$VETTED/SHA256SUMS" --output "$OUT/ngertiin"
bash deploy/cloud/verify.sh --computer "$OUT/ngertiin"
```

The optional exercise needs host networking with shared loopback, free ports 18567–18569 and a writable temporary Docker bind mount for the unprivileged Node user. It first checks a real tool call and cancellation with the staged Pi in a container without external networking. It then runs the staged CLI, OpenAB and Pi behind the Cloud Caddy routing policy. It uses a temporary replica set, object store, synthetic Chief, model stream and CSV. It advances the idle deadline, restarts Linux on the same data directory and fires one scheduled occurrence twice. It checks report bytes, access from other accounts, retention through pause and private ZIPs. Cleanup removes the test services and data. This exercise simulates supplier control and runs the CLI directly. It provides no evidence about hosted networking, systemd, invoice totals or actual wake latency.

Each `cloud.pilot.local_generation` line reports the local admission-to-ready interval, elapsed time from Send or scheduled dispatch to turn completion, and simulated metered seconds. The container peak is sampled after export and before pause using [cgroup v2 memory.peak](https://docs.kernel.org/admin-guide/cgroup-v2.html). A missing counter produces `null`.

Record the staged manifest digest and release checksums separately from the supplier template digest. Install the staged tree as root-owned files at `/opt/ngertiin` on a clean disposable image with Bash, curl, Python 3 and systemd. Install `ngertiin-private.service` in `/etc/systemd/user/`. Keep the unit disabled at boot. Enable lingering for the unprivileged host account. Give this account a private home on the persistent `/data` mount, without privilege escalation or access to other tenants. Check browser dependencies and display on the intended image before offering those features.

Run the following as that account using the same execution path as activation. Set `version` to the reviewed CLI release. Confirm the unit has no overrides or stored credentials. Keep an independent known-good image for rollback.

```sh
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
systemctl --user daemon-reload
NGERTIIN_RUNTIME_VERSION="$version" /opt/ngertiin/bin/verify-computer
```

Snapshot only a clean, stopped image. Each start uses a fresh one-time join over standard input. Activation stops the previous host, disables automatic updates and removes the transient join file. The host must report the expected CLI and Pi versions before handoff. All live access goes through the approved application and signed-upload origins.

## Separately authorized supplier exercise

Obtain a fresh written ceiling including storage, egress and cleanup, an isolated supplier workspace, a cleanup owner and a reviewed quote before ordering. Prepare a private directory outside the checkout with mode 0700 and an approval JSON file with mode 0600. Never place secrets in that file. Inject only the disposable `NGERTIIN_PROBE_INSTABOX_KEY` from an operator secret store. Use the actual absolute path with no symlink components.

| JSON field | Required value |
| --- | --- |
| `approval`, `workspace` | Unique authorization reference and exact isolated workspace ID. Use letters, digits, hyphens or underscores. |
| `isolated`, `syntheticOnly` | Both true |
| `approvedUntil` | UTC ISO timestamp more than 35 minutes away |
| `maximumCents`, `quotedMaximumCents` | Approved USD cents up to 100 and a verified upper bound within that ceiling |
| `templateDigest` | Exact `sha256:` digest of the approved supplier template |
| `mode` | `pilot` plus `snapshot` with the clean base snapshot ID, or separately authorized `free-capability` plus `templateVersion` for agent-browser |

```sh
bun --no-env-file apps/server/scripts/cloud-qualify.ts "$PRIVATE/approval.json"
```

The probe checks workspace, tier, allowed size and baseline inventory. Pilot requires 2 vCPU, 4096 MiB and a 20 GiB disk. The Free capability check requests 4 vCPU, 8192 MiB and 20 GiB and cannot qualify the paid size. It permits the npm registry for the pinned installation and then closes egress. The order requests an initially stopped machine, archive after 1500 seconds and deletion after 1800 seconds. The pilot requests a 15-minute maximum per start. The command records each intent before dispatch in an exclusive `<approval>.jsonl` beside the approval file. Treat those records as private.

If ordering, stop, rollback or deletion is uncertain, freeze new orders. Reconcile by recorded operation, ownership tag, disk and final supplier inventory. Keep the original journal. Check for a late order and residual snapshots, and escalate any unconfirmed removal. Do not repeat an unresolved order with a fresh key. Verify the invoice independently. A missing usage result or successful local exercise cannot establish the invoice total. Complete the network, location, outage, real host join, cancellation and cost checks on the worksheet before approval.

## Confirm a restored private disk

Use this only after a separately approved supplier restore to the same stopped machine. Keep the original case, checkpoint and operation receipt in restricted storage. Quarantine the allocation, confirm its pause and reconcile outstanding work. Stop the application and its workers. Use the qualified fleet profile with `NGERTIIN_CLOUD_GLOBAL_STOP=1`, `NGERTIIN_CLOUD_PROVISIONING=0` and `NGERTIIN_CLOUD_MANAGED_AI=0`.

From `apps/server`, run the following with the recovery environment already supplied to the process.

```sh
bun --no-env-file scripts/cloud-confirm-restore.ts < /private/recovery/receipt.json
```

The JSON object must contain exactly `teamId`, `allocationId`, `generation`, `operationId`, `snapshotId`, `snapshotSeq` and `reference`. Use the checkpoint's original positive sequence and the incident or `OPS-` case reference. Keep credentials and customer content out of this file.

The tool reads the supplier receipt, checkpoint and stopped disk. It records the verified checkpoint and audit entry together and revokes pending exports. It cannot issue a restore, start a machine or release quarantine. On failure, keep execution disabled and reconcile the original operation. After verification, the Cloud Owner can release the quarantine separately. A new authorized start must establish a fresh generation and host credential on the same disk.

## Live process configuration

Use a separate multi-tenant environment with fixtures disabled. Configure the [pilot budget](../README.md#optional-pilot-budget), verified AI profile and processing location. Set `NGERTIIN_CLOUD_INSTABOX_API_KEY` in the service secret store separately from the legacy Box key and the probe key. Set `NGERTIIN_CLOUD_INSTABOX_PROFILE` to a strict JSON object with `workspace`, `snapshot`, `templateDigest`, `qualification`, `location` and `runtimeVersion` from the approved worksheet. The qualification reference must be 8–100 characters. Keep the profile installed during drain and cleanup.

Use the same HTTPS origin for the app, auth and `NGERTIIN_PUBLIC_BACKEND_URL`. Use a separate HTTPS `NGERTIIN_FILE_TRANSFER_S3_PUBLIC_ENDPOINT` for signed PUTs. The VM allowlist contains only those two hostnames. The application host routes the authenticated Pi completion POST and the team-scoped runtime skills GET. The upload host accepts only the transfer bucket's upload paths. Keep the admin surface private.

Enable provisioning only under the approved budget and operator controls. To stop admissions use the global stop and disable provisioning. Keep reconciliation running until the supplier confirms every active stop, the ledger settles, and retained or expired disks match the fleet view. Quarantine mismatches. Compare supplier usage, operator overhead and customer intervals separately before clearing incidents. Deployment, payment activation and final acceptance each require a separate decision.
