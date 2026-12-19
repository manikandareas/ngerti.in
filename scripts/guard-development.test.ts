import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";

import { expect, spyOn, test } from "bun:test";

import { withBuildSlot } from "./build-slot";
import {
  developmentMemoryProblem,
  macMemoryMonitor,
  runGuardedDevelopment,
} from "./guard-development";

const normalHost = "1";
const sample = (rows: string) => (path: string) => (path === "/bin/ps" ? rows : normalHost);

const fixture = (receipt: string) => [
  "-c",
  'sleep 60 & worker=$!; trap \'wait "$worker" 2>/dev/null; exit 0\' TERM; printf "%s %s" "$$" "$worker" > "$1"; wait "$worker"',
  "fixture",
  receipt,
];

test("stops at critical macOS pressure or excessive owned resident memory", () => {
  expect(developmentMemoryProblem(2, 180, 8192)).toBeUndefined();
  expect(developmentMemoryProblem(4, 0, 8192)).toBeDefined();
  expect(developmentMemoryProblem(1, 180, 8192)).toBeUndefined();
  expect(developmentMemoryProblem(1, 4096, 8192)).toContain("4096 MiB resident");
  expect(developmentMemoryProblem(1, 10239, 32768)).toBeUndefined();
  expect(developmentMemoryProblem(1, 10240, 32768)).toContain("10240 MiB resident");
});

test("rejects missing or malformed macOS memory readings", () => {
  for (const output of [undefined, "", "warning", "1.2.3"]) {
    expect(macMemoryMonitor(true, () => output)()).toContain("memory pressure");
  }
  for (const output of [undefined, "", "20 -", "20 432\nmissing RSS"]) {
    expect(macMemoryMonitor(true, (path) => (path === "/bin/ps" ? output : normalHost))(20)).toContain(
      "resident memory",
    );
  }
});

test("counts only resident memory in the guarded group", () => {
  const halfRamKiB = Math.ceil(totalmem() / 2048);

  expect(macMemoryMonitor(true, sample(`21 ${halfRamKiB} 21\n20 12 20`))(20)).toBeUndefined();
  expect(macMemoryMonitor(true, sample(`20 ${halfRamKiB - 128} 20\n20 128 22`))(20)).toContain(
    "MiB resident memory",
  );
});

test("checks and startup yield at once, but a running workspace survives brief critical spikes", () => {
  let pressure = "4";
  let rss = 58 * 1024;
  const read = (path: string) => path === "/bin/ps" ? `20 ${rss} 20\n32 102400 32` : pressure;
  const session = macMemoryMonitor(true, read);
  const warn = spyOn(console, "warn").mockImplementation(() => {});

  try {
    expect(session()).toContain("critical");
    expect(macMemoryMonitor(false, read)(20)).toContain("critical");
    for (const level of ["4", "4", "2", "4", "1"]) {
      pressure = level;
      expect(session(20)).toBeUndefined();
    }
    pressure = "4";
    for (let i = 0; i < 7; i++) expect(session(20)).toBeUndefined();
    expect(JSON.parse(warn.mock.calls.at(-1)![1]).processes).toEqual([{ pid: 20, rssKiB: rss }]);
    expect(session(20)).toContain("critical");
    rss = Math.ceil(totalmem() / 2048);
    expect(macMemoryMonitor(true, read)(20)).toContain("resident memory");
  } finally {
    warn.mockRestore();
  }
});

test.skipIf(process.platform !== "darwin")("serializes checks and releases the slot on failure", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ngertiin-build-slot-"));
  const events: string[] = [];

  try {
    const first = withBuildSlot(async () => {
      events.push("first");
      await Bun.sleep(50);
      events.push("failed");
      throw new Error("fixture");
    }, undefined, directory);
    const second = withBuildSlot(async () => events.push("second"), undefined, directory);

    await expect(first).rejects.toThrow("fixture");
    await second;
    expect(events).toEqual(["first", "failed", "second"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32")("refuses to spawn when host memory cannot be read", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ngertiin-memory-guard-startup-"));
  const receipt = join(directory, "pids");

  try {
    const code = await runGuardedDevelopment(directory, "/bin/sh", fixture(receipt), () =>
      macMemoryMonitor(true, () => {})(),
    );

    expect(code).toBe(1);
    expect(await Bun.file(receipt).exists()).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32")("stops the development process and its worker when RSS readings fail", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ngertiin-memory-guard-"));
  const receipt = join(directory, "pids");
  let group: number | undefined;
  let deniedProbe = false;
  const kill = process.kill.bind(process);
  const killSpy = spyOn(process, "kill").mockImplementation((pid, signal) => {
    if (group && pid === -group && signal === 0 && !deniedProbe) {
      deniedProbe = true;
      throw Object.assign(new Error("Cannot probe the process group"), { code: "EPERM" });
    }

    return kill(pid, signal);
  });

  try {
    const code = await runGuardedDevelopment(
      directory,
      "/bin/sh",
      fixture(receipt),
      (pid) => {
        group = pid;

        return macMemoryMonitor(true, (path) => (path === "/bin/ps" ? undefined : normalHost))(pid);
      },
    );

    expect(code).toBe(1);
    expect(deniedProbe).toBe(true);
    const [runner, worker] = readFileSync(receipt, "utf8").split(" ").map(Number);

    expect(() => process.kill(runner!, 0)).toThrow();
    expect(() => process.kill(worker!, 0)).toThrow();
  } finally {
    killSpy.mockRestore();
    rmSync(directory, { recursive: true, force: true });
  }
}, 15_000);

test.skipIf(process.platform === "win32")("stops a detached development group on shell hangup", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ngertiin-memory-guard-hup-"));
  const receipt = join(directory, "pids");
  const running = runGuardedDevelopment(
    directory,
    "/bin/sh",
    fixture(receipt),
    () => {},
  );
  let pids = "";

  try {
    for (let attempt = 0; attempt < 50 && !pids; attempt++) {
      pids = await Bun.file(receipt).text().catch(() => "");
      if (!pids) await Bun.sleep(20);
    }
    expect(pids).toMatch(/^\d+ \d+$/);
    process.emit("SIGHUP", "SIGHUP");
    expect(await Promise.race([running, Bun.sleep(2500).then(() => null)])).toBe(0);
    for (const pid of pids.split(" ").map(Number)) expect(() => process.kill(pid, 0)).toThrow();
  } finally {
    process.emit("SIGTERM", "SIGTERM");
    await running;
    rmSync(directory, { recursive: true, force: true });
  }
}, 15_000);
