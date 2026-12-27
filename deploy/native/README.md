# Ngertiin Cloud on the shared VPS

The Cloud pilot runs directly under systemd. The existing shared Traefik listener still terminates public TLS on ports 80 and 443. Its file provider loads `traefik.yml` and forwards only the app and the Cloud upload prefix to native Caddy. Keep the shared listener and its bridge until other tenants move. Community and its file routes are separate.

## Releases

The timer checks the public GitHub `main` branch one minute after each check finishes. It needs no repository write key, webhook or public runner. Only changes to the release inputs (server, web, admin, CLI installer, packages or Bun version) trigger a restart. A landing or docs change alone leaves the active revision in place. Only trusted maintainers may merge into production. A push can activate before the independent CI suite completes.

```sh
systemctl status ngn-deploy.timer
journalctl -u ngn-deploy.service -n 40
readlink /srv/ngn/current
systemctl start ngn-deploy.service
```

The unprivileged build account prepares a separate release using the repository's Bun version and locked dependencies. An atomic symlink change activates the web files and the API and private owner processes restart. Expect a brief interruption. A failed health check restores the previous release and blocks another activation of that revision. After resolving the cause, run `/opt/ngn/bin/deploy retry`.

For manual rollback run `/opt/ngn/bin/deploy rollback`. This disables the timer until `systemctl enable --now ngn-deploy.timer`. Rollback switches application code only. Check data compatibility before reverting. Never restart an old pilot against stale volumes after new writes.

## Host configuration

`install` updates the reviewed scripts, shared Cloud routing rules and systemd units on the provisioned host. Run it as root from a reviewed checkout, then restart `ngn@proxy` if routing changed. Host configuration is deliberately outside the automatic app checkout.

- `/opt/ngn/bin` holds Bun 1.4.3, Node 24.18.0, Caddy 2.11.9, MongoDB 8.0.32, Redis 7.4.12 and RustFS 1.0.0. Upgrade Bun on the host before changing `.bun-version`.
- `ngn-build` owns the bare Git mirror at `/var/lib/ngn-build/source.git` and the release directories in `/srv/ngn/releases`. Root owns the active and previous links.
- `ngn@api`, `ngn@owner`, `ngn@private`, `ngn@proxy`, `ngn@mongo`, `ngn@redis` and `ngn@storage` each run as their own `ngn-<role>` user. Root reads per-service environment files from `/etc/ngn/private`. The admin TLS proxy listens on loopback only.
- Preserve `/etc/ngn`, the per-unit systemd drop-ins, `ngn-egress.service`, firewall rules and `/var/lib/ngn-*` service state separately from releases. The MongoDB replica hostname is mapped inside its unit. Recheck the explicit API and owner IP allowlists when suppliers change addresses. Only the Traefik bridge peer may reach Caddy on port 28500.
- Back up MongoDB, Redis, object data, replica keys, private TLS material and encryption secrets before storage changes. Migration snapshots in `/var/backups/ngn` contain private data. Keep ongoing off-host backups separately.

GitHub Actions builds [the landing page](https://ngerti.in) with `bun run build:cloudflare` when its inputs change on `main`. The deploy step uses the repository variable `CLOUDFLARE_ACCOUNT_ID` and secret `CLOUDFLARE_API_TOKEN`, scoped to the `ngertiin-www` Worker. Manage domains in Cloudflare. Mintlify publishes [the docs](https://docs.ngerti.in) directly from `apps/docs` on `main` through its GitHub App.
