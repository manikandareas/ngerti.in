// Exercise the real packaged supervisor over its operator channel. This profile
// has no account, API or vendor credentials. Only test-owned files are used.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { stopChild } from "./installed-fixture";

const windows = process.platform === "win32";
const hash = (id: string) => createHash("sha256").update(id).digest("hex");
const agentHome = (home: string) => (windows ? join(home, "Agent data") : home);

export function jobEnvironment(runtime: string, node: string, home: string) {
  return {
    OPENAB_RUNTIME_TERMINAL_HOME: agentHome(home),
    OPENAB_RUNTIME_JOBS: JSON.stringify({
      attachments: [
        node,
        join(runtime, "attachment-job.mjs"),
        "--local-root",
        join(home, ".ngertiin-attachments"),
      ],
      "session-homes": [node, join(runtime, "session-home-reclaim-job.mjs")],
    }),
  };
}

async function channel(host: string, key: string) {
  const socket = new WebSocket(`ws://${host}/acp`, [`openab.bearer.${key}`, "acp.v1"]);
  let sequence = 0;
  async function call(method: string, params: object) {
    const id = ++sequence;
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timeout);
        socket.close();
        reject(Error(`Packaged runtime did not answer ${method}.`));
      };
      const timeout = setTimeout(fail, 25_000);
      socket.onerror = fail;
      socket.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== id) return;
        clearTimeout(timeout);
        if (!reply.result)
          reject(Error(`Packaged runtime rejected ${method} (${reply.error?.code}).`));
        else resolve(reply.result);
      };
      const send = () => socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      if (socket.readyState === WebSocket.OPEN) send();
      else socket.onopen = send;
    });
  }
  try {
    await call("initialize", { protocolVersion: 1 });
    return {
      close: () => socket.close(),
      async job(name: string, data: object, expectedExit = 0) {
        const reply = await call("_openab/runtime/job", {
          jobId: randomUUID(),
          job: name,
          stdin: JSON.stringify(data),
          timeoutMs: 20_000,
        });
        assert.equal(
          reply.exitCode,
          expectedExit,
          `Unexpected ${name} status (expected ${expectedExit}).`,
        );
        assert.equal(reply.timedOut, false);
        assert.equal(reply.truncated, false);
        return JSON.parse(String(reply.stdout));
      },
    };
  } catch (error) {
    socket.close();
    throw error;
  }
}

export async function checkInstalledJobs(host: string, key: string, node: string, home: string) {
  const { job, close } = await channel(host, key);
  try {
    const bytes = Buffer.from("Ngertiin · 雪\r\n");
    const url = `data:application/octet-stream;base64,${bytes.toString("base64")}`;
    const file = { url, name: "../Folder\\Output 雪.txt", size: bytes.length };
    const { paths } = await job("attachments", { files: [file] });
    assert.equal(basename(paths[0]), "Output 雪.txt");
    assert.deepEqual(await readFile(paths[0]), bytes);
    const failed = await job("attachments", { files: [{ ...file, size: bytes.length - 1 }] }, 1);
    assert.equal(failed.paths, undefined);

    const sessionId = randomUUID();
    const homes = join(agentHome(home), ".ngertiin", "session-homes");
    const active = join(homes, hash(sessionId));
    const peer = `${active}.${hash("teammate")}`;
    const stale = `${active}.reclaim-1-${randomUUID()}`;
    const other = join(homes, hash(randomUUID()));
    for (const path of [active, peer, stale, other])
      await mkdir(path, { recursive: true, mode: 0o700 });
    const run = async () => (await job("session-homes", { sessionId })).result;
    if (windows) {
      assert.equal(await run(), "in_use", "A legacy home without ownership must be retained.");
      assert.ok(existsSync(active));
    }
    const owner = Bun.spawn([node, "-e", "setInterval(() => {}, 5000)"], {
      cwd: active,
      env: { HOME: active, USERPROFILE: active, SystemRoot: process.env.SystemRoot },
      stdout: "ignore",
      stderr: "ignore",
    });
    try {
      if (windows) {
        for (const path of [active, peer, stale])
          await writeFile(join(path, `.ngertiin-owner-${owner.pid}`), "", { flag: "wx" });
      }
      assert.equal(await run(), "in_use", "A live session must retain its home.");
      assert.equal(owner.exitCode, null);
      assert.ok(existsSync(active));
    } finally {
      await stopChild(owner);
    }
    assert.equal(await run(), "removed", "Cleanup did not resume after the session exited.");
    for (const path of [active, peer, stale]) assert.equal(existsSync(path), false);
    assert.ok(existsSync(other));
    assert.equal(await run(), "absent");
    console.log(
      "Verified packaged jobs, attachment limits, live session retention and crash cleanup.",
    );
  } finally {
    close();
  }
}
