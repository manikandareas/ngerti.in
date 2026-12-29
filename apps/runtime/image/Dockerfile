# syntax=docker/dockerfile:1.19

# The Ngertiin runtime image. BASE_IMAGE is any image built from
# openab/Dockerfile; only its `openab` binary is used.
# See the repository README for the build.
#
# Runs as uid/gid 1000 (node) with all caps dropped — everything here must be
# usable without root.

# No default: a baked-in default would publish the operator's registry path in
# the image config, and every caller already knows which base it is taking from.
ARG BASE_IMAGE
# Selects the final stage below: claude-code, codex, cloud-computer, grok, antigravity, opencode, hermes or dsh.
ARG RUNTIME_PROVIDER=claude-code

FROM ${BASE_IMAGE:?BASE_IMAGE-build-arg-is-required-see-the-README} AS openab

FROM node:22-trixie-slim AS node22
FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd AS common
COPY --from=node22 /usr/local/ /usr/local/
# Keep the existing workspace volume owner without inheriting Ubuntu's extra groups.
RUN userdel -r ubuntu && groupadd -g 1000 node && useradd -m -u 1000 -g node -s /bin/bash node

ENV DEBIAN_FRONTEND=noninteractive

ARG INSTALL_HEADLESS_BROWSER=true

# Only what the agent loop, the helpers and the skills need on every turn.
# Everything else is in tools/manifest.json and installs on first use.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get install -y --no-install-recommends \
        ca-certificates curl procps ripgrep tini bubblewrap socat unzip \
        bash coreutils util-linux acct \
        git jq openssh-client libstdc++6 python3 python3-venv \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
        -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
        > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/* \
    && rm /etc/apt/apt.conf.d/docker-clean \
    && ln -s /usr/bin/python3 /usr/local/bin/python

# Ubuntu's chromium-browser package is a Snap launcher. Use a verified standalone browser.
RUN if [ "$INSTALL_HEADLESS_BROWSER" = true ]; then \
      set -eu; \
      case "$(dpkg --print-architecture)" in \
        amd64) url=https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/1778570/chrome-linux.zip; \
          digest=59d723a75e7807849080b96964c8783bd902856243ac000ff21d58ab3bac35cc ;; \
        arm64) url=https://cdn.playwright.dev/builds/cft/159.0.8154.112/linux-arm64/chrome-linux-arm64.zip; \
          digest=e843c235a8544e90d5db31d8113d49b3cffc40e57e3701280791a455c2994b5d ;; \
        *) exit 1 ;; \
      esac; \
      apt-get update && apt-get install -y --no-install-recommends \
        fonts-liberation libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxdamage1 libxrandr2 \
        libxcomposite1 libxfixes3 libxkbcommon0 libatk-bridge2.0-0t64 libcups2t64; \
      curl --retry 3 -fsSL "$url" -o /tmp/browser.zip; \
      echo "$digest  /tmp/browser.zip" | sha256sum -c -; \
      unzip -q /tmp/browser.zip -d /opt; \
      ln -s /opt/chrome-linux*/chrome /usr/bin/chromium; \
      chromium --version; \
      rm -rf /tmp/browser.zip /var/lib/apt/lists/*; \
    fi

ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium

# Replace the npm bundled with Node 22 and its vulnerable cross-spawn copy.
RUN npm install --global --ignore-scripts --no-audit --no-fund npm@11.21.3 && rm -rf /root/.npm

COPY tools/ /opt/ngertiin-runtime/tools/
RUN chmod -R a+rX /opt/ngertiin-runtime \
 && chmod 755 /opt/ngertiin-runtime/tools/ngertiin-tools.mjs \
 && ln -s /opt/ngertiin-runtime/tools/ngertiin-tools.mjs /usr/local/bin/ngertiin-tools \
 && ngertiin-tools build /usr/local/bin \
 && kubectl version --client && zeabur version

COPY --chmod=755 sync-skills.sh /usr/local/bin/ngertiin-sync-skills
COPY --chmod=755 seed-codex-auth.sh /usr/local/bin/ngertiin-seed-codex-auth
COPY reply-image-stream.mjs reply-images.mjs runtime-defaults.mjs mcp-bridge-config.mjs session-home.mjs \
     provider-slot.mjs process-death.mjs acp-shim.mjs hermes-session.mjs opencode-session.mjs pi-session.mjs pi-chat.mjs native-question.mjs /opt/
# Sourced via BASH_ENV, so it is read, never executed.
COPY --chmod=644 runtime-guard.sh /opt/ngertiin-runtime/runtime-guard.sh
COPY codex-login.mjs claude-login.mjs claude-usage-probe.mjs mcp-http-bridge.mjs panel-job.mjs /opt/ngertiin-runtime/
COPY grok-login.mjs antigravity-login.mjs antigravity-status.mjs antigravity-status-cli.mjs opencode-login.mjs \
     hermes-login.mjs hermes-providers.json dsh-login.mjs dsh-sign-in.mjs /opt/ngertiin-runtime/
# COPY --chmod also affects newly created destination directories.
# Runtime helpers must be traversable by the non-root init and agent containers.
RUN chmod 755 /opt/ngertiin-runtime \
 && chmod 644 /opt/ngertiin-runtime/runtime-guard.sh /opt/ngertiin-runtime/codex-login.mjs \
      /opt/ngertiin-runtime/claude-login.mjs /opt/ngertiin-runtime/claude-usage-probe.mjs /opt/ngertiin-runtime/grok-login.mjs \
      /opt/ngertiin-runtime/antigravity-login.mjs /opt/ngertiin-runtime/opencode-login.mjs \
      /opt/ngertiin-runtime/hermes-login.mjs /opt/ngertiin-runtime/hermes-providers.json \
      /opt/ngertiin-runtime/dsh-login.mjs /opt/ngertiin-runtime/dsh-sign-in.mjs \
      /opt/ngertiin-runtime/mcp-http-bridge.mjs /opt/ngertiin-runtime/panel-job.mjs

FROM common AS claude-code
# Pin the SDK used by the adapter so the model picker lists current models and
# retains the idle wakeup fixes introduced in SDK 0.3.238.
# The committed lockfile is the integrity boundary for this build step.
ARG CLAUDE_AGENT_SDK_VERSION=0.3.322
COPY claude-agent-acp/package.json claude-agent-acp/package-lock.json \
     claude-agent-acp/patch-adapter.mjs claude-agent-acp/session-state.mjs \
     claude-agent-acp/turn-completion.mjs claude-agent-acp/default-effort.mjs \
     claude-agent-acp/project-instructions.mjs claude-agent-acp/ask-user-question.mjs \
     claude-agent-acp/refresh-gate.mjs claude-agent-acp/rate-limit-updates.mjs \
     /opt/ngertiin-claude-agent-acp/
# The lockfile carries no libc field, so npm installs the musl build of the
# SDK's native CLI beside the glibc one this Debian image runs.
RUN cd /opt/ngertiin-claude-agent-acp \
 && npm ci --omit=dev --ignore-scripts --cache /tmp/npm-cache \
 && rm -rf /tmp/npm-cache node_modules/@anthropic-ai/claude-agent-sdk-linux-*-musl \
 && test "$(node -p "require('./node_modules/@anthropic-ai/claude-agent-sdk/package.json').version")" = \
      "${CLAUDE_AGENT_SDK_VERSION}" \
 && node patch-adapter.mjs node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js \
 && ln -s "/opt/ngertiin-claude-agent-acp/node_modules/@anthropic-ai/claude-agent-sdk-linux-$(node -p process.arch)/claude" \
      /usr/local/bin/claude \
 && claude --version
# claude.ai connectors act as the signed-in account's owner, not the Ngertiin
# sender. host.mjs sets this too, but a pod without a join token never runs it.
ENV PATH="/opt/ngertiin-claude-agent-acp/node_modules/.bin:${PATH}" \
    OPENAB_AGENT_COMMAND="claude-agent-acp" \
    OPENAB_AGENT_AUTH_COMMAND="claude auth login" \
    OPENAB_ADAPTER_VERSION="claude-agent-acp@0.74.0" \
    ENABLE_CLAUDEAI_MCP_SERVERS=false

FROM common AS codex
COPY codex-acp/package.json codex-acp/package-lock.json \
     codex-acp/patch-adapter.mjs codex-acp/session-config.mjs codex-acp/steering.mjs \
     codex-acp/restore-history.mjs codex-acp/process-death.mjs codex-acp/ask-user-input.mjs \
     codex-acp/ultrafast.mjs codex-acp/turn-usage.mjs \
     /opt/ngertiin-codex-acp/
RUN cd /opt/ngertiin-codex-acp \
 && npm ci --omit=dev --ignore-scripts --cache /tmp/npm-cache \
 && rm -rf /tmp/npm-cache \
 && node patch-adapter.mjs node_modules/@agentclientprotocol/codex-acp/dist/index.js
ENV PATH="/opt/ngertiin-codex-acp/node_modules/.bin:${PATH}" \
    OPENAB_AGENT_COMMAND="codex-acp" \
    OPENAB_AGENT_AUTH_COMMAND="codex login --device-auth" \
    OPENAB_ADAPTER_VERSION="codex-acp@1.1.4"

# A member's cloud computer: started with NGERTIIN_JOIN_TOKEN it runs the agent host, as a
# Mac does, which finds each agent CLI on PATH. Codex comes from the stage below it, Claude
# Code is the pinned, unmodified binary of the claude-code stage, Pi installs from npm, and
# OpenCode, Grok and Antigravity install on first use (tools/manifest.json).
FROM codex AS cloud-computer
ARG PI_VERSION=1.8.0
COPY --from=claude-code /opt/ngertiin-claude-agent-acp /opt/ngertiin-claude-agent-acp
RUN ln -s "/opt/ngertiin-claude-agent-acp/node_modules/@anthropic-ai/claude-agent-sdk-linux-$(node -p process.arch)/claude" \
      /usr/local/bin/claude \
 && claude --version \
 && npm install -g --prefix /usr/local --cache /tmp/npm-cache "@earendil-works/pi-coding-agent@${PI_VERSION}" \
 && rm -rf /tmp/npm-cache \
 && pi --version \
 && codex --version
# The org runtime runs this image with Pi as its agent (C4): the shim at /opt runs Pi
# through pi-acp, installed beside it.
COPY pi-acp/package.json pi-acp/package-lock.json pi-acp/patch-adapter.mjs /opt/
RUN cd /opt \
 && npm ci --omit=dev --ignore-scripts --cache /tmp/npm-cache \
 && rm -rf /tmp/npm-cache \
 && node patch-adapter.mjs node_modules/pi-acp/dist/index.js \
 && rm patch-adapter.mjs
ENV ENABLE_CLAUDEAI_MCP_SERVERS=false

# Grok Build, Antigravity and OpenCode speak ACP themselves, so they take no adapter:
# the shim adds the Ngertiin layer in front of the agent. None is in this image (the
# first two are proprietary); tools/manifest.json installs the pinned build on first
# use, into the home volume.
FROM common AS grok
ENV OPENAB_AGENT_COMMAND="node /opt/acp-shim.mjs grok" \
    OPENAB_AGENT_AUTH_COMMAND="grok login --device-auth" \
    OPENAB_ADAPTER_VERSION="grok@1.0.46" \
    NGERTIIN_RUNTIME_PREINSTALL=grok

FROM common AS antigravity
ENV OPENAB_AGENT_COMMAND="node /opt/acp-shim.mjs antigravity" \
    OPENAB_ADAPTER_VERSION="antigravity-cli@1.5.4" \
    NGERTIIN_RUNTIME_PREINSTALL=antigravity-cli \
    OPENAB_RUNTIME_AUTH_COMMAND="node /opt/ngertiin-runtime/antigravity-status-cli.mjs"

FROM common AS opencode
# OpenCode answers on its free models with no provider connected, so it is always signed in.
ENV OPENAB_AGENT_COMMAND="node /opt/acp-shim.mjs opencode" \
    OPENAB_AGENT_AUTH_COMMAND="opencode providers login" \
    OPENAB_RUNTIME_AUTH_COMMAND="echo true" \
    OPENAB_ADAPTER_VERSION="opencode@1.18.35" \
    NGERTIIN_RUNTIME_PREINSTALL=opencode

# Hermes Agent speaks ACP itself too, but ships no binaries and its PyPI package is stale:
# the tagged source installs from its own uv.lock, on the only Python it supports (3.14),
# with the uv build Hermes's own installer pins. On-demand installs stay off: they build
# a second environment, without ACP, and every later start moves to it.
FROM common AS hermes
# The sign-in's provider list, regenerated from the pinned Hermes below and compared.
COPY hermes-providers.py /tmp/hermes-providers.py
ARG HERMES_VERSION=0.23.1
ARG HERMES_SHA256=52a8eb321f368576034f40595491abf9646b60c3861eee0cf45f610e5faa9bb6
ARG UV_VERSION=0.13.5
RUN arch=$(uname -m) \
 && case "$arch" in \
      x86_64) uv_sha256=f68d291c75783122dad58ab77def0e13f3233f358731db5d6d7e8715603b928f ;; \
      aarch64) uv_sha256=4bb69cf95ed13f23713bb7bc09f241896ea0c75b7c557e615a20604b82f9c403 ;; \
      *) echo "unsupported architecture $arch" >&2; exit 1 ;; \
    esac \
 && cd /tmp \
 && curl -fsSLo uv.tar.gz \
      "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-${arch}-unknown-linux-gnu.tar.gz" \
 && echo "${uv_sha256}  uv.tar.gz" | sha256sum -c - \
 && tar -xzf uv.tar.gz --strip-components=1 "uv-${arch}-unknown-linux-gnu/uv" \
 && curl -fsSLo hermes.tar.gz \
      "https://github.com/NousResearch/hermes-agent/archive/refs/tags/v${HERMES_VERSION}.tar.gz" \
 && echo "${HERMES_SHA256}  hermes.tar.gz" | sha256sum -c - \
 && install -d -m 755 /opt/hermes \
 && tar -xzf hermes.tar.gz --strip-components=1 -C /opt/hermes \
 && rm -rf /opt/hermes/tests /opt/hermes/website /opt/hermes/contributors \
 && cd /opt/hermes \
 && UV_NO_CONFIG=1 UV_CACHE_DIR=/tmp/uv-cache UV_PYTHON_INSTALL_DIR=/opt/hermes-python \
      UV_PROJECT_ENVIRONMENT=/opt/hermes/.venv \
      /tmp/uv sync --frozen --no-dev --extra acp --python 3.14.8 --compile-bytecode \
 && rm -rf /tmp/uv /tmp/uv.tar.gz /tmp/hermes.tar.gz /tmp/uv-cache \
 && chmod -R a+rX /opt/hermes /opt/hermes-python \
 && ln -s /opt/hermes/.venv/bin/hermes /usr/local/bin/hermes \
 && HERMES_HOME=/tmp/hermes-check HERMES_DISABLE_LAZY_INSTALLS=1 hermes acp --check \
 && HERMES_HOME=/tmp/hermes-check HERMES_DISABLE_LAZY_INSTALLS=1 \
      /opt/hermes/.venv/bin/python -I /tmp/hermes-providers.py > /tmp/hermes-providers.json \
 && node -e 'const { readFileSync: r } = require("node:fs"); require("node:assert").deepStrictEqual(JSON.parse(r(process.argv[1])), JSON.parse(r(process.argv[2])), "hermes-providers.json is stale: regenerate it with hermes-providers.py")' \
      /tmp/hermes-providers.json /opt/ngertiin-runtime/hermes-providers.json \
 && rm -rf /tmp/hermes-check /tmp/hermes-providers.py /tmp/hermes-providers.json
ENV OPENAB_AGENT_COMMAND="node /opt/acp-shim.mjs hermes" \
    OPENAB_AGENT_AUTH_COMMAND="hermes auth add" \
    OPENAB_ADAPTER_VERSION="hermes@0.23.1" \
    HERMES_DISABLE_LAZY_INSTALLS=1

# DeepSeek Harness (MIT, npm) needs Node 24, so this stage alone carries it beside the
# image's Node 22, which every other process keeps using. `dsh` runs on Node 24.
FROM node:24-trixie-slim AS node24
FROM common AS dsh
ARG DSH_VERSION=0.2.2-rc.1
COPY --from=node24 /usr/local/bin/node /opt/ngertiin-node24/bin/node
COPY --from=node24 /usr/local/lib/node_modules/npm /opt/ngertiin-node24/lib/node_modules/npm
RUN PATH="/opt/ngertiin-node24/bin:${PATH}" \
    node /opt/ngertiin-node24/lib/node_modules/npm/bin/npm-cli.js install \
      --prefix /opt/ngertiin-dsh --omit=dev --no-audit --no-fund "@deepseek-ai/dsh@${DSH_VERSION}" \
 && rm -rf /opt/ngertiin-node24/lib/node_modules/npm /root/.npm \
 && printf '#!/bin/sh\nexec /opt/ngertiin-node24/bin/node /opt/ngertiin-dsh/node_modules/@deepseek-ai/dsh/lib/bin.js "$@"\n' \
      > /usr/local/bin/dsh \
 && chmod 755 /usr/local/bin/dsh \
 && chmod -R a+rX /opt/ngertiin-node24 /opt/ngertiin-dsh \
 && test "$(dsh --version)" = "${DSH_VERSION}"
ENV OPENAB_AGENT_COMMAND="node /opt/acp-shim.mjs dsh" \
    OPENAB_ADAPTER_VERSION="dsh@${DSH_VERSION}" \
    DSH_HOME=/home/node/.dsh

FROM ${RUNTIME_PROVIDER}
ARG RUNTIME_PROVIDER

COPY --from=openab /usr/local/bin/openab /usr/local/bin/openab

# The named build context contains the verified agent archive from this release.
ARG NGERTIIN_AGENT_VERSION
RUN --mount=from=agent,source=.,target=/release,ro \
    test -n "${NGERTIIN_AGENT_VERSION}" \
 && cd /release \
 && sha256sum -c agent.tar.gz.sha256 \
 && install -d -m 755 /opt/ngertiin-agent \
 && tar -xzf agent.tar.gz -C /opt/ngertiin-agent \
 && chmod -R a+rX /opt/ngertiin-agent
ENV NGERTIIN_LOCAL_RUNTIME_DIR=/opt/ngertiin-agent \
    NGERTIIN_CLI_VERSION="${NGERTIIN_AGENT_VERSION}"

# The openab commit the binary was built from, reported on ACP initialize.
ARG OPENAB_BUILD_SHA
ENV OPENAB_BUILD_SHA="${OPENAB_BUILD_SHA}" \
    HOME=/home/node

# What a Ngertiin-provisioned pod has always set, which a self-hosted container had
# to rediscover by hand. None of them can move into config.toml — openab reads
# them only as environment.
#
# GATEWAY_ALLOWED_USERS is the gateway-wide L3 identity allowlist, not an ACP switch:
# openab defaults it to deny-all, and an ACP prompt arrives as sender `acp_client`, so
# without this entry the runtime accepts a session and then refuses its first prompt.
# An operator who also enables Discord, Slack or LINE must ADD their sender ids here
# rather than drop the line, or those platforms are denied instead.
#
# The runtime console serves `GET /`: a fresh volume opens a setup page, and each
# Ngertiin team connects with its own revocable key through a pairing code. The console
# keeps its state beside the tools on the home volume. Override with
# OPENAB_RUNTIME_CONSOLE=false and a password in OPENAB_ACP_AUTH_KEY.
ENV OPENAB_ACP_ENABLED=true \
    OPENAB_ACP_MCP_SERVERS=true \
    OPENAB_ACP_STREAMING=true \
    GATEWAY_ALLOWED_USERS=acp_client \
    OPENAB_RUNTIME_CONSOLE=true \
    OPENAB_RUNTIME_STATE_DIR=/home/node/.ngertiin-runtime \
    OPENAB_RUNTIME_CONNECT_URL_TEMPLATE="ngertiin://connect-runtime?url={url}&code={code}&exp={exp}"

# What `_openab/runtime/login` runs, and where the credential it produces lands. Empty
# unless the build supplies them, which makes the runtime report "cannot tell" rather
# than "signed out". The caller selects the pair — see the README.
ARG RUNTIME_LOGIN_COMMAND
ARG RUNTIME_AUTH_FILE
ENV OPENAB_RUNTIME_LOGIN_COMMAND="${RUNTIME_LOGIN_COMMAND}" \
    OPENAB_RUNTIME_AUTH_FILE="${RUNTIME_AUTH_FILE}"

# The one-shot commands `_openab/runtime/job` may run, as `name=argv`. The caller only
# names a job; it never supplies argv. `tools` feeds the runtime console's tool list.
# The timeout ceiling matches the backend's dashboard panel execution budget.
ENV OPENAB_RUNTIME_JOBS="panel=node --max-old-space-size=512 /opt/ngertiin-runtime/panel-job.mjs;tools=node /opt/ngertiin-runtime/tools/ngertiin-tools.mjs list --json" \
    OPENAB_RUNTIME_JOB_MAX_TIMEOUT_MS=300000

# The volumes whose usage `_openab/runtime/state` reports to the operator.
ENV OPENAB_RUNTIME_DISK_PATHS=/home/node,/workspace

# Read by openab's `GET /` status page (see zeabur/openab#40): a human-readable
# runtime label and the image's own release version, so a self-hosted operator
# can sanity-check a fresh deploy in a browser with zero auth. The caller
# supplies the label; RUNTIME_VERSION defaults empty for a bare local build.
ARG RUNTIME_LABEL
ARG RUNTIME_VERSION
ENV OPENAB_RUNTIME_LABEL="${RUNTIME_LABEL}" \
    OPENAB_RUNTIME_VERSION="${RUNTIME_VERSION}"

# openab exits when the file its CMD names is missing, so the image carries one
# and a bare `docker run` needs no volume. A mount at /etc/openab/config.toml
# replaces this file; openab reads that single path and merges nothing.
COPY openab-config.claude-code.toml openab-config.codex.toml openab-config.grok.toml \
     openab-config.antigravity.toml openab-config.opencode.toml openab-config.hermes.toml \
     openab-config.dsh.toml /tmp/ngertiin-config/
# A cloud computer without a join token starts as the Codex runtime it is built on.
RUN config="/tmp/ngertiin-config/openab-config.${RUNTIME_PROVIDER}.toml" \
 && if [ "${RUNTIME_PROVIDER}" = cloud-computer ]; then config=/tmp/ngertiin-config/openab-config.codex.toml; fi \
 && install -d -m 755 /etc/openab \
 && install -m 644 "$config" /etc/openab/config.toml \
 && rm -rf /tmp/ngertiin-config

# `node` cannot create a directory at the root, and a self-hosted container has
# nothing mounted here. A volume at this path replaces it.
RUN install -d -o node -g node -m 755 /workspace

COPY --chmod=755 runtime-start.sh /usr/local/bin/ngertiin-runtime-start
WORKDIR /home/node
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD pgrep -x openab || exit 1
# In the entrypoint so a replaced command still runs it.
ENTRYPOINT ["tini", "--", "/usr/local/bin/ngertiin-runtime-start"]
CMD ["openab", "run", "-c", "/etc/openab/config.toml"]

USER node
RUN test -x /opt/ngertiin-runtime \
 && test -r /opt/ngertiin-runtime/mcp-http-bridge.mjs \
 && test -r /opt/ngertiin-runtime/runtime-guard.sh \
 && test -r /opt/ngertiin-runtime/codex-login.mjs \
 && node -e "import('/opt/ngertiin-runtime/codex-login.mjs')" \
 && test -r /opt/ngertiin-runtime/claude-login.mjs \
 && test -r /opt/ngertiin-runtime/claude-usage-probe.mjs \
 && test -r /opt/ngertiin-runtime/grok-login.mjs \
 && test -r /opt/ngertiin-runtime/antigravity-login.mjs \
 && test -r /opt/ngertiin-runtime/antigravity-status.mjs \
 && test -r /opt/ngertiin-runtime/antigravity-status-cli.mjs \
 && test -r /opt/ngertiin-runtime/opencode-login.mjs \
 && test -r /opt/ngertiin-runtime/hermes-login.mjs \
 && test -r /opt/ngertiin-runtime/hermes-providers.json \
 && test -r /opt/ngertiin-runtime/dsh-login.mjs \
 && test -r /opt/ngertiin-runtime/dsh-sign-in.mjs \
 && test -r /opt/ngertiin-runtime/panel-job.mjs \
 && test -r /opt/ngertiin-agent/host.mjs \
 && test -r /etc/openab/config.toml \
 && test -r /opt/provider-slot.mjs \
 && test -x /usr/local/bin/ngertiin-runtime-start \
 && test -w /workspace \
 && openab --version \
 && command -v "${OPENAB_AGENT_COMMAND%% *}"
