// Test process only. The installed app talks to its real API and tunnel. This
// fixture sends a fixed sequence through the server using its parent IPC pipe.
// Only the synthetic page and storage objects are served on loopback.

import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

if (
  process.env.NGERTIIN_TEST_TUNNEL !== "1" ||
  !process.send ||
  process.env.MONGODB_DB !== "desktop_candidate" ||
  process.env.NGERTIIN_BIND_HOST !== "127.0.0.1"
)
  throw new Error("The tunnel test requires the isolated candidate API.");

// Keep the real multipart route and team check. Only the upstream reply
// is synthetic. An isolated test issuer never uses a deployment key.
if (process.env.NGERTIIN_TEST_AUDIO === "1") {
  const send = globalThis.fetch;
  let received = 0;
  globalThis.fetch = Object.assign(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "api.openai.com") return send(input, init);
    const body = init?.body;
    if (
      url.pathname !== "/v1/audio/transcriptions" ||
      init?.method !== "POST" ||
      !(body instanceof FormData) ||
      body.get("model") !== "whisper-1" ||
      new Headers(init.headers).get("authorization") !== "Bearer desktop-synthetic-audio"
    )
      return new Response(null, { status: 403 });
    const file = body.get("file");
    if (!(file instanceof File) || file.size < 512 || file.size > 512_000)
      return new Response(null, { status: 422 });
    // Bun infers the multipart File type from the filename. WebM and MP4
    // containers can carry audio only and still arrive with a video MIME.
    const head = Buffer.from(await file.slice(0, 12).arrayBuffer());
    const format = head.toString("latin1");
    const mime = file.type.split(";")[0];
    const valid =
      (file.name === "dictation.wav" &&
        ["audio/x-wav", "audio/wav"].includes(mime) &&
        format.startsWith("RIFF") &&
        format.endsWith("WAVE")) ||
      (file.name === "dictation.ogg" && mime === "audio/ogg" && format.startsWith("OggS")) ||
      (file.name === "dictation.mp4" &&
        ["audio/mp4", "video/mp4"].includes(mime) &&
        format.slice(4, 8) === "ftyp") ||
      (file.name === "dictation.webm" &&
        ["audio/webm", "video/webm"].includes(mime) &&
        head.readUInt32BE(0) === 0x1a45dfa3);
    if (!valid) return new Response(null, { status: 422 });
    received++;
    return Response.json({ text: `Desktop sample ${received} accepted`, language: "english" });
  }, send);
  process.env.OPENAI_API_KEY = "desktop-synthetic-audio";
}

const sample = "Desktop transfer · 雪";
const size = Buffer.byteLength(sample);
const check = (value) => {
  if (!value) throw Error("Test condition failed.");
};
const devices = "../../../server/src/lib/agent/devices/";
let active = false;

async function probe({ step, userId, deviceId, teamId, unavailable, name, downloads }, report) {
  if (step === "near-expiry") {
    report("session-expiry");
    const { userSessions, SESSION_ABSOLUTE_MS } = await import(
      "../../../server/src/lib/identity/sessions.ts"
    );
    check(/^[a-f0-9]{24}$/.test(userId));
    const sessions = userSessions();
    check((await sessions.countDocuments({ userId })) === 1);
    const now = Date.now();
    // Age only the disposable login. Leave the host clock and the server's renewal code alone.
    const result = await sessions.updateOne(
      { userId },
      {
        $set: {
          createdAt: new Date(now - SESSION_ABSOLUTE_MS + 6000),
          lastUsedAt: new Date(now - 120000),
          expiresAt: new Date(now + 4000),
        },
      },
    );
    check(result.modifiedCount === 1);
    return;
  }
  const { getAgentDevice, isActiveTeamMember } = await import(`${devices}store.ts`);
  const { runtimePresenceStore } = await import(`${devices}local-runtime/presence.ts`);
  const { DeviceRuntimeSocket } = await import(`${devices}local-runtime/socket.ts`);
  const { tunnelBus } = await import(`${devices}local-runtime/bus.ts`);
  const { dispatchLocalDownload } = await import(`${devices}download.ts`);
  const { dispatchLocalUpload } = await import(`${devices}upload.ts`);
  const { ObjectId } = createRequire(join(process.cwd(), "package.json"))("mongodb");
  const presence = runtimePresenceStore();
  if (step === "harness" && !deviceId && process.env.NGERTIIN_TEST_BOX === "synthetic") {
    // The native WebKit probe owns exactly one test computer. Keep its
    // machine-derived identifier inside the application and isolated API.
    const { listAgentDevicesForUser } = await import(`${devices}store.ts`);
    const registered = await listAgentDevicesForUser(userId);
    check(registered.length === 1 && !registered[0].box);
    deviceId = registered[0].deviceId;
  }
  const owner = await getAgentDevice(userId, deviceId);
  check(
    owner && !owner.box && owner.userId === userId && (await isActiveTeamMember(userId, teamId)),
  );
  if (step === "previous-host") {
    report("previous-host");
    const peer = await import("./previous-host.mjs");
    return peer.verifyPreviousHost({ userId, teamId }, report);
  }
  if (step === "harness") {
    // Registration precedes CLI discovery, login probes and OpenAB startup.
    // Wait for the actual user-selected local harness, never a remote fallback.
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const current = (await presence.get(userId, deviceId))?.status;
      report("full-mode");
      check(current?.mode === "full_runtime" && current.localExec);
      const agent = current.agents?.opencode;
      report("local-provider");
      if (agent) {
        report("local-provider-version");
        check(agent.version === "opencode 2.0.0");
        report("local-provider-login");
        check(agent.cli?.installed && agent.cli.loggedIn);
        return;
      }
      await Bun.sleep(250);
    }
    throw Error();
  }
  check(["bridge", "disabled", "full"].includes(step) && /^[a-f0-9-]{36}$/.test(name));
  const status = (await presence.get(userId, deviceId))?.status;
  const full = step === "full";
  check(status?.mode === (full ? "full_runtime" : "bridge"));
  check(status.localExec === full);
  if (!full) check(status.harnessHost === false && !status.localTerminal && !status.desktopOpen);
  const session = `candidate-${name}`;
  const scope = { teamId: new ObjectId(teamId), userId, sessionId: session };
  let reads = 0,
    uploaded = false,
    video = 0,
    browserReads = 0,
    finalized = false;
  const store = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/report") {
        check(!req.headers.get("cookie"));
        browserReads++;
        return new Response(sample, {
          headers: { "content-type": "text/plain", "content-length": String(size) },
        });
      }
      if (path === "/sample" && req.method === "GET") {
        reads++;
        return new Response(sample);
      }
      if (path === "/upload" && req.method === "PUT") {
        uploaded = (await req.text()) === sample;
        return new Response("", { status: uploaded ? 200 : 400 });
      }
      if (path === "/movie" && req.method === "PUT") {
        const data = Buffer.from(await req.arrayBuffer());
        if (
          data.subarray(4, 8).toString() === "ftyp" ||
          data.subarray(0, 4).toString("hex") === "1a45dfa3"
        )
          video = data.length;
        return new Response("", { status: video ? 200 : 400 });
      }
      return new Response(
        `<!doctype html><title>Installed preview</title><h1>Bridge test</h1>
    <button onclick="document.querySelector('p').textContent='Verified control'">Apply</button><p>Initial</p><a href="/report" download>Report</a>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
  const url = store.url.origin;
  const file = full
    ? join(process.env.HOME, `full-${name}.txt`)
    : `~/Downloads/Ngertiin/Test 日本 ${name}.txt`;
  const groupId = new ObjectId().toHexString();
  const download = (overwrite) =>
    dispatchLocalDownload(userId, deviceId, { path: file, groupId, overwrite }, scope, {
      transfers: {
        resolve: async () => ({
          files: [{ downloadUrl: `${url}/sample`, size, fileName: "test.txt" }],
        }),
      },
    });
  const upload = () =>
    dispatchLocalUpload(userId, deviceId, file, scope, {
      timeoutMs: 15000,
      transfers: {
        create: async (_, _direction, files) => ({
          groupId,
          files: files.map((item) => ({ ...item, uploadUrl: `${url}/upload` })),
        }),
        finalize: async () => {
          finalized = uploaded;
          return { status: uploaded ? "ready" : "failed" };
        },
      },
    });
  try {
    if (step === "disabled") {
      report("opt-out");
      check(
        !status.localUpload &&
          !status.localDownload &&
          !status.browserDownload &&
          !status.capabilities?.includes("files"),
      );
      check((await download(false)).error === "update_required");
      check((await upload()).error === "device_disconnected_or_update_required");
      check(!reads && !uploaded);
      return;
    }
    report("save");
    check(status.localDownload && status.localUpload && status.capabilities.includes("files"));
    const result = await download(false);
    check(!result.error && result.size === size && reads === 1);
    report("existing");
    check((await download(false)).error === "file_exists" && reads === 1);
    if (!full && unavailable) {
      report("deny-replace");
      const replaced = await download(true);
      if (replaced.error !== "transfer_denied") report(`replace-${replaced.error ?? "saved"}`);
      check(replaced.error === "transfer_denied" && reads === 1);
      report("deny-upload");
      const result = await upload();
      if (result.error !== "transfer_denied") report(`upload-${result.error ?? "saved"}`);
      check(result.error === "transfer_denied" && !uploaded);
    }
    if (full) {
      report("upload");
      check((await readFile(file, "utf8")) === sample);
      check((await upload()).size === size);
      for (let i = 0; i < 100 && !finalized; i++) await Bun.sleep(80);
      check(uploaded && finalized);
      await unlink(file);
      return;
    }
    if (!status.localBrowser) return { missingBrowser: true };
    const call = (action, options = {}) =>
      new Promise((resolve, reject) => {
        report(action);
        const socket = new DeviceRuntimeSocket(
          {
            userId,
            actorId: userId,
            teamId,
            deviceId,
            purpose: "browser",
            ...(action === "download" ? { browserDownload: true } : {}),
          },
          { bus: tunnelBus(), presence },
        );
        const timer = setTimeout(() => {
          socket.close();
          reject(Error());
        }, 30000);
        socket.addEventListener("open", () =>
          socket.send(JSON.stringify({ t: "call", team: teamId, session, action, ...options })),
        );
        socket.addEventListener("message", (event) => {
          const { t, result } = JSON.parse(event.data);
          if (t !== "result") return;
          if (result?.isError) reject(Error());
          else resolve(result);
          socket.close();
        });
        socket.addEventListener("close", () => {
          clearTimeout(timer);
          reject(Error());
        });
        socket.connect().catch(reject);
      });
    const open = await call("open", { url });
    const tab = JSON.parse(open.content[0].text).tab;
    check(Number.isInteger(tab));
    check(JSON.parse((await call("tabs")).content[0].text).length === 1);
    check(
      JSON.parse((await call("tabs", { session: `${session}-other` })).content[0].text).length ===
        0,
    );
    await call("eval", {
      tab,
      script: "document.cookie='sample=1';localStorage.setItem('sample','1')",
    });
    report("browser-download");
    check(status.browserDownload === true);
    const saved = JSON.parse((await call("download", { tab, selector: "a" })).content[0].text);
    check(saved.size === size && browserReads === 1);
    const match = /^~\/Downloads\/Ngertiin\/(browser-[0-9a-f-]{36}\.txt)$/.exec(saved.path);
    check(match);
    const fileOnDisk = join(downloads, "Ngertiin", match[1]);
    check((await readFile(fileOnDisk, "utf8")) === sample);
    await unlink(fileOnDisk);
    await call("record_start", { tab });
    await call("navigate", { tab, url: `${url}/preview` });
    check(JSON.parse((await call("record_stop", { tab })).content[0].text).requests > 0);
    const replayRun = randomUUID();
    await call("replay_start", { tab, replayRun });
    await call("click", { tab, selector: "button", replayRun });
    const view = await call("read", { tab, replayRun });
    check(view.content.some((x) => x.text?.includes("Verified control")));
    await Bun.sleep(750);
    const replay = await call("replay_stop", { tab, replayRun });
    check(replay.replayFile.size > 0);
    await call("replay_upload", { tab, replayRun, url: `${url}/movie` });
    check(video === replay.replayFile.size);
    await call("close", { tab });
    await Bun.sleep(2200);
    const next = JSON.parse((await call("open", { url })).content[0].text).tab;
    check(next !== tab);
    const fresh = await call("eval", {
      tab: next,
      script: "!document.cookie && localStorage.getItem('sample')===null",
    });
    check(fresh.content[0].text === "true");
    await call("close", { tab: next });
  } finally {
    await store.stop(true);
  }
}

process.on("message", async (message) => {
  if (active) return;
  active = true;
  let stage = "access";
  try {
    const handle = message.step?.startsWith("box-")
      ? (await import("./remote-box.mjs")).remoteBox
      : probe;
    const result = await handle(message, (value) => {
      stage = value;
    });
    process.send({ probe: "ok", missingBrowser: !!result?.missingBrowser });
  } catch {
    process.send({ probe: stage });
  } finally {
    active = false;
  }
});
