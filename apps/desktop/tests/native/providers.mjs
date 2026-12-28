// Run with the installed Node executable outside the source tree. Only
// generated accounts in disposable profiles, with loopback model endpoints.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative } from "node:path";
import { probeAgentCli } from "../../../web/host/main/local-runtime/agent-cli.ts";
import { runLoginWrapper } from "../../../web/host/main/local-runtime/agent-login.ts";
import {
  agentEnv,
  agentLoginEnv,
  readBundle,
} from "../../../web/host/main/local-runtime/config.ts";
import { writeZshenv } from "../../../web/host/main/local-runtime/shell-guard.ts";
import { endpoint } from "./provider-endpoint.mjs";
import { expectedVersion, installMuse, installNpm } from "./provider-install.mjs";
import { exerciseSession } from "./provider-session.mjs";

const windows = process.platform === "win32";
const bundle = readBundle(dirname(process.execPath));
if (!bundle) throw Error("Run the profile tests with the installed desktop Node.");
const hosted = process.env.RUNNER_ENVIRONMENT === "github-hosted";
const preinstalled = hosted ? null : process.env.NGERTIIN_TEST_VENDOR_BIN;
if (!preinstalled && !hosted)
  throw Error("Set NGERTIIN_TEST_VENDOR_BIN to a disposable CLI directory.");
// Resolve macOS /var versus /private/var before a provider compares its
// native working directory with the absolute fixture file path.
const root = realpathSync.native(mkdtempSync(join(tmpdir(), "Provider tests 日本語 ")));
function dir(...parts) {
  const result = join(root, ...parts);
  mkdirSync(result, { mode: 0o700, recursive: true });
  return result;
}
const prefix = dir("vendor");
const bin = preinstalled ?? (windows ? prefix : dir("vendor", "bin"));
const home = dir("owner");
const temp = dir("tmp");
const system = Object.fromEntries(
  [
    "SystemRoot",
    "SystemDrive",
    "ProgramData",
    "WINDIR",
    "ComSpec",
    "PATHEXT",
    "ProgramW6432",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "USER",
    "USERNAME",
    "LOGNAME",
    "LANG",
    "SHELL",
  ].flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])),
);
const clean = {
  ...system,
  HOME: home,
  USERPROFILE: home,
  TMP: temp,
  TEMP: temp,
  TMPDIR: temp,
  APPDATA: dir("owner", "AppData", "Roaming"),
  LOCALAPPDATA: dir("owner", "AppData", "Local"),
  PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter),
  CI: "true",
  TERM: "dumb",
  CLAUDE_SECURESTORAGE_CONFIG_DIR: dir("keychain"),
};
const limited = {
  ...clean,
  HTTPS_PROXY: "http://127.0.0.1:1",
  HTTP_PROXY: "http://127.0.0.1:1",
  NO_PROXY: "localhost,127.0.0.1,::1",
  DISABLE_TELEMETRY: "1",
  DISABLE_ERROR_REPORTING: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_AUTOUPDATER: "1",
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  OPENCODE_DISABLE_MODELS_FETCH: "1",
  PI_SKIP_VERSION_CHECK: "1",
  MUSE_NO_AUTO_UPDATE: "1",
};
const profiles = ["claude-code", "codex", "opencode", "pi", "muse-code"];
let stage;
const step = (phase) => {
  stage = phase;
};
async function login(launch, key) {
  const env = agentLoginEnv(launch);
  const line = env.OPENAB_RUNTIME_LOGIN_COMMAND;
  const [command, ...args] = line.startsWith("[") ? JSON.parse(line) : line.split(" ");
  const type = await runLoginWrapper({ command, args, env }, key);
  if (type !== (key ? "authenticated" : "signedOut")) throw Error();
}
async function check(provider) {
  step("discovery");
  const agentHome = dir(provider, "agent");
  const status = () => probeAgentCli(provider, limited, agentHome);
  const probe = await status();
  const path = probe.installed && relative(bin, probe.path);
  if (
    !path ||
    isAbsolute(path) ||
    path.startsWith("..") ||
    !expectedVersion(provider, probe.version)
  )
    throw Error();
  step("empty profile");
  if (probe.loggedIn !== (provider === "muse-code" ? null : false)) throw Error();
  const launch = {
    provider,
    agentHome,
    env: limited,
    bundle,
    adapter: bundle.adapters[provider],
    nodeExecPath: process.execPath,
    cliPath: probe.path,
    workspace: dir(provider, "workspace"),
    openabHome: dir(provider, "openab"),
  };
  if (provider === "claude-code" || provider === "codex") {
    step("local API key selection");
    await login(launch, (provider === "codex" ? "sk-" : "sk-ant-") + randomUUID());
    const selected = await status();
    if (!selected.loggedIn || !selected.apiKey || selected.accountKey) throw Error();
    step("remove local API key");
    await login(launch, null);
    if ((await status()).loggedIn !== false) throw Error();
  }
  if (provider === "pi") {
    step("Pi model catalog");
    if (!probe.proxyModels?.length) throw Error();
    // Personal credentials must never take priority over a key-bound turn.
    writeFileSync(
      join(dir(provider, "agent", ".pi/agent"), "auth.json"),
      JSON.stringify({ fixture: { type: "api_key", key: randomUUID() } }),
      { mode: 0o600 },
    );
  }
  step("configure isolated gateway");
  writeZshenv(launch);
  const env = {
    ...limited,
    ...agentEnv(launch),
    OPENAB_CREDENTIALS_DIR: dir(provider, "credentials"),
  };
  const context = { NGERTIIN_SESSION_ID: randomUUID() };
  const modelServer = await endpoint(launch, env, context);
  try {
    step("isolated login status");
    if (["pi", "opencode"].includes(provider) && !(await status()).loggedIn) throw Error();
    const fixture = { launch, env, context, modelServer, step };
    const sid = await exerciseSession(fixture);
    await exerciseSession(fixture, sid);
    console.log(
      "Verified real",
      provider,
      probe.version,
      "with local model responses, attachment reference, one-time refusal and approval, active cancellation and process restart.",
    );
  } catch (error) {
    console.error("Model endpoint stages", modelServer.stages());
    throw error;
  } finally {
    modelServer.close();
  }
}
try {
  let failed = false;
  if (!preinstalled) {
    // npm's CLI selectors are synchronous. Do not block an in-flight
    // network request until after its deadline on a slow Windows install.
    try {
      installNpm(prefix, clean);
    } catch {
      console.error("npm test dependencies unavailable.");
      failed = true;
    }
    let asset = "channel";
    try {
      await installMuse(bin, (step) => {
        asset = step;
      });
    } catch {
      console.error("Muse test dependency unavailable at", asset);
      failed = true;
    }
  }
  for (const provider of profiles) {
    try {
      await check(provider);
    } catch {
      failed = true;
      console.error("Profile check failed for", provider, "at", stage);
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
}
