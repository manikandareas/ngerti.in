# Ngertiin

Ngertiin is a persistent AI agent workspace for individuals and teams. Sign in from the web or desktop workspace, pair your own Computer and AI provider (such as Codex), and run durable Tasks, Project Workspaces, Goals, and Routine without handing control of your machine or provider credentials to a shared runtime.

> **Current status:** **Ngertiin 0.2.0 Beta** (limited beta / developer preview, candidate `bc8ac864`). Web workspace access and single-host Linux self-hosting are verified; the macOS Apple Silicon desktop build is a **developer preview** built from source or archive and is **not** Apple Developer ID signed or notarized.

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

Requires macOS 14+ (Apple Silicon), Bun `1.4.3`, Node `24.18.0`, pnpm, and Rust `1.99.0`:

```bash
git clone https://github.com/manikandareas/ngerti.in.git
cd ngerti.in
bun install --frozen-lockfile
pnpm --dir apps/web install --frozen-lockfile
bun run package:desktop
```

See the [Desktop setup & first-run guide](apps/docs/getting-started/install.mdx) for clean-profile launch, permissions, and troubleshooting.

### Self-host on a Linux VPS

```bash
cd deploy/production
./init-env.sh
# Fill in NGERTIIN_APP_HOST, NGERTIIN_FILES_HOST, ACME_EMAIL, RESEND_API_KEY, and NGERTIIN_EMAIL_FROM in .env
./preflight.sh
docker compose up -d
```

See the [Self-hosting deployment guide](apps/docs/self-hosting/deployment.mdx) and [deploy/production/README.md](deploy/production/README.md) for the verified single-host setup, backups, and operations.

## Documentation

Public documentation lives in the independent Mintlify project at [`apps/docs/`](apps/docs/):

- **Getting Started:** [Overview](apps/docs/getting-started/overview.mdx) · [Install & Setup](apps/docs/getting-started/install.mdx) · [First Task](apps/docs/getting-started/first-task.mdx)
- **Using Ngertiin:** [Bots & Tasks](apps/docs/use-ngertiin/bots-and-tasks.mdx) · [Project Workspaces](apps/docs/use-ngertiin/projects.mdx) · [Goals & Routine](apps/docs/use-ngertiin/goals-and-routine.mdx)
- **Computers & Providers:** [Connect a Computer](apps/docs/computers-and-providers/connect-computer.mdx) · [AI Providers](apps/docs/computers-and-providers/providers.mdx)
- **Self-hosting & Operations:** [Deployment](apps/docs/self-hosting/deployment.mdx) · [Operations & Backups](apps/docs/self-hosting/operations.mdx) · [Troubleshooting](apps/docs/self-hosting/troubleshooting.mdx) · [Data & Privacy](apps/docs/self-hosting/data-and-privacy.mdx)
- **Developers:** [Development Quick Start](apps/docs/developers/development.mdx) · [Release Notes & Changelog](apps/docs/changelog.mdx)

Preview the documentation site locally:

```bash
cd apps/docs
npm run dev
```

## Releases, support, and feedback

- **Releases & artifacts:** [GitHub Releases](https://github.com/manikandareas/ngerti.in/releases)
- **Issues & beta feedback:** [GitHub Issues](https://github.com/manikandareas/ngerti.in/issues) — do not paste `.env` files, tokens, or private conversation transcripts into public issues.

## License and notices

Ngertiin is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for full license terms, upstream attribution, and third-party notices (including the MIT-licensed `apps/runtime/openab` component).
