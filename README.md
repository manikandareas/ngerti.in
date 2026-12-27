# Ngertiin

Ngertiin is a persistent AI agent workspace for individuals and teams. Sign in from the web or desktop workspace, pair your own Computer and AI provider (such as Codex), and run durable Tasks, Project Workspaces, Goals, and Routine without handing control of your machine or provider credentials to a shared runtime.

> **Current status:** **Ngertiin 0.2.0 Beta** (limited beta / developer preview). The Compose quick start uses preview images from `6cfda123`. The macOS Apple Silicon desktop build is a **developer preview** built from source or archive and is **not** Apple Developer ID signed or notarized.

## Key capabilities

- **Persistent Bots & Tasks:** Private DMs and shared team conversations with streaming replies, Inbox approvals, Stop/retry controls, and durable transcripts.
- **User-owned Computers:** Pair your own Mac so agent code runs in your authorized execution domain with your chosen AI provider and billing account.
- **Project Workspaces:** Attach real folders and Git repositories, work in isolated worktrees, and inspect file changes and diffs before merging.
- **Goals & Routine:** Track long-running responsibilities with Goals and schedule recurring checks with Routine.
- **App Integrations:** Connect external SaaS tools via Composio and per-team connectors with explicit scoping.

## Supported platforms & access paths

| Surface | Beta 0.2.0 support |
| --- | --- |
| **Web workspace** | Supported on your HTTPS deployment (beta origin: [demo.ngerti.in](https://demo.ngerti.in)). |
| **Desktop (macOS)** | macOS 14+ Apple Silicon developer preview built from source (`bun run package:desktop`). No notarized public Mac installer is offered in this release. |
| **Computer runtime** | User-owned registered Mac via Desktop or `ngertiin agent`. Multi-user beta does not offer a shared hosted runtime across unrelated users. |
| **AI providers** | **Codex** is the verified primary beta journey. Claude Code, OpenCode, Pi (ACP), and Muse Code (API-key mode) remain available with explicit compatibility limits. |
| **Self-hosting** | Single-host Linux `x86_64` Docker Compose profile in [deploy/production/](deploy/production/README.md) with MongoDB replica set, Redis, RustFS, and HTTPS. |

## Quick start

### Use the web workspace

1. Open your deployed HTTPS workspace (for invited beta users: [https://demo.ngerti.in](https://demo.ngerti.in)).
2. Sign in with your verified email address using the 6-digit Email OTP code.
3. Pair your Mac Computer and connect Codex, then start your first Task.

### Build the macOS developer preview from source

Requires macOS 14+ (Apple Silicon), Bun `1.4.3`, Node `24.18.0`, and Rust `1.99.0`:

```bash
git clone https://github.com/manikandareas/ngerti.in.git
cd ngerti.in
bun install --frozen-lockfile
bun install --frozen-lockfile --cwd apps/web
bun run package:desktop
```

See the [Desktop setup & first-run guide](apps/docs/get-started/install.mdx) for clean-profile launch, permissions, and troubleshooting.

### Self-host on a Linux VPS

Use Linux x86_64 with Docker Engine 24+, Compose v2, two DNS names pointing to the host, free ports 80/443 and a verified Resend sender. The checkout pins four preview images from the same commit.

For a new single-organization host with Python 3.9+, run the guided installer from the repository root. Have your Resend API key ready. Use the same Linux account for future operations.

```bash
./deploy/production/ngertiin-server install --local
```

The installer generates secrets, configures Caddy, starts Docker Compose and checks both HTTPS endpoints. Run `~/.local/share/ngertiin-server/ngertiin-server doctor` to check the installation again. See [managed upgrades and rollback](deploy/production/README.md#guided-installation).

#### Manual alternative

Start in the repository root. If you downloaded a versioned Compose bundle and its checksum instead, run `sha256sum -c ngertiin-compose.tar.gz.sha256` and then `tar -xzf ngertiin-compose.tar.gz` in an empty directory.

```bash
cd deploy/production
./init-env.sh
# Fill in NGERTIIN_APP_HOST, NGERTIIN_FILES_HOST, ACME_EMAIL, RESEND_API_KEY, and NGERTIIN_EMAIL_FROM in .env
./preflight.sh
docker compose pull
docker compose up -d --wait --wait-timeout 300
./healthcheck.sh
```

See the [Self-hosting install guide](apps/docs/self-hosting/install.mdx) and [deploy/production/README.md](deploy/production/README.md) for single-host setup, backups, and operations.

## Documentation

Read the [public documentation](https://docs.ngerti.in) or edit the Mintlify source in [`apps/docs/`](apps/docs/).

- **Guides:** [Quickstart](apps/docs/get-started/quickstart.mdx) · [Concepts](apps/docs/get-started/concepts.mdx) · [Tasks](apps/docs/using/tasks.mdx) · [Bots](apps/docs/using/bots.mdx) · [Computers](apps/docs/computers/overview.mdx) · [AI Providers](apps/docs/account/ai-providers.mdx)
- **Self-hosting:** [Overview](apps/docs/self-hosting/overview.mdx) · [Install](apps/docs/self-hosting/install.mdx) · [Backups](apps/docs/self-hosting/backups.mdx) · [Troubleshooting](apps/docs/self-hosting/troubleshooting.mdx)
- **Reference:** [CLI](apps/docs/reference/cli.mdx) · [Environment variables](apps/docs/reference/environment-variables.mdx) · [Error codes](apps/docs/reference/error-codes.mdx) · [FAQ](apps/docs/reference/faq.mdx)
- **Developers:** [Architecture](apps/docs/developers/architecture.mdx) · [Local development](apps/docs/developers/local-development.mdx) · [Release notes](apps/docs/changelog.mdx)

Preview the documentation site locally:

```bash
cd apps/docs
bun run dev
```

## Releases, support, and feedback

- **Releases & artifacts:** [GitHub Releases](https://github.com/manikandareas/ngerti.in/releases)
- **Issues & beta feedback:** [GitHub Issues](https://github.com/manikandareas/ngerti.in/issues) — do not paste `.env` files, tokens, or private conversation transcripts into public issues.

## License and notices

Ngertiin is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for full license terms, upstream attribution, and third-party notices (including the MIT-licensed `apps/runtime/openab` component).
