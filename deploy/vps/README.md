# Ngertiin Cloud on manik

Operate the Cloud pilot as `manik` from `~/ngertiin`. Community, Dokploy and the shared Traefik listener have their own lifecycles. Keep Docker running. The server and web Dockerfiles link to the shared build recipes. Only CI builds images.

## Operations

```sh
cd ~/ngertiin
docker compose ps
docker compose logs --tail=100 -f server
./scripts/health.sh
./scripts/backup.sh
./scripts/rollback.sh
```

The root `.env` contains release image digests, the Caddy revision and the public routing switch. Keep `private/{server,admin,redis,rustfs}.env` as mode 0600 raw files with one literal KEY=value per line. Keep the owner MFA key out of the API service. Never commit production files. Preserve the existing database replica key, identity, encryption keys and bucket credentials. The stack expects initialized data under `data/{mongodb,redis,rustfs,caddy}`.

## Routing

Traefik uses the web service labels on `dokploy-network` for `app.ngerti.in` and only the Cloud transfer prefix of `files.ngerti.in`. One Caddyfile contains separate public and private configurations. The admin API binds to its container loopback. The private Caddy listener publishes only on host loopback port 29445. Tailscale Serve forwards TCP port 443 to that listener. Never enable Funnel. The admin DNS-only record points to the VPS tailnet IP. Owner access requires Tailscale, trust in the local certificate issuer and MFA. Renew the certificate in `private/tls` before expiry and recreate admin. The signing key stays off the VPS.

Private overlay networks require the existing Swarm host. Keep the dedicated bridge networks `ngertiin-cloud-egress` and `ngertiin-cloud-owner`, their fixed addresses and outbound firewall allowlists. Recheck the allowlists when service providers change endpoints.

## Releases

The GitHub Actions workflow builds changed image inputs, reuses existing digests and publishes to GHCR. Keep main protected. Only trusted maintainers may change deployment files or workflows. Repository secrets `NGN_VPS_HOST`, `NGN_VPS_HOST_KEY` and `NGN_VPS_DEPLOY_KEY` are for the SSH job. The matching public key on the host has `restrict,command="/home/manik/ngertiin/scripts/receive.sh"`. Registry authentication is temporary. Set repository variable `NGN_VPS_DEPLOY` to `stage` to pull images only or `enabled` for a checked deployment. Remove it to suspend deployment. The host also requires `releases/live`.

Each release records the commit, image digests, routing configuration and scripts. Compose reconciles web, server and admin without restarting the data services. Apply data service changes during a separate maintenance window. A health failure restores the previous application configuration. Manual rollback swaps the two releases and leaves persistent data intact. Confirm schema compatibility before rollback. A later main push can deploy again.

## Recovery

Daily local backups briefly freeze the six services while copying a crash-consistent snapshot. They resume before compression and encryption. Check the log in `backups/`, disk space and the checksum sidecars. Preserve `private/backup.key` separately from the encrypted files. Backups are local only and cannot protect against loss of this VPS.

```sh
./scripts/restore.sh backups/cloud-YYYYMMDDTHHMMSSZ.tar.gz.gpg "$HOME/ngertiin/releases/recovery-check"
```

Restore requires an absent destination. It checks the digest, decrypts and extracts without starting services or replacing live files. Validate the recovered data on isolated networks with public ingress, outbound providers and alerts disabled. Before a production restore, stop writes, snapshot the latest data and reconcile any newer writes. Never run two copies against the same data. Retain the backup key, restore the matching release metadata and only resume automation after checking health and the public routes.
