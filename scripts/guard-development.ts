import { spawn, spawnSync } from "node:child_process";
import { totalmem } from "node:os";

import { withBuildSlot } from "./build-slot";

const MiB = 1024 ** 2;

export function developmentMemoryProblem(
  pressure: number,
  rssMiB: number,
  ramMiB: number,
): string | undefined {
  if (rssMiB >= Math.min(ramMiB / 2, 10 * 1024)) {
    return `The Ngertiin development process group reached ${Math.round(rssMiB)} MiB resident memory.`;
  }
  if (pressure >= 4) return "macOS memory pressure is critical.";
}

function readMemoryCommand(path: string, args: string[]): string | undefined {
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = spawnSync(path, args, { encoding: "utf8", timeout: 2500 });

    if (result.status === 0) return result.stdout.trim();
  }

  return undefined;
}

export function macMemoryMonitor(session: boolean, read = readMemoryCommand) {
  let criticalSamples = 0;
  let previousPressure = 1;

  return (pid?: number): string | undefined => {
    const sysctl = read("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]);

    if (!sysctl || !/^\d+$/u.test(sysctl.trim())) return "Cannot read macOS memory pressure.";
    const pressure = Number(sysctl);
    const ramMiB = totalmem() / MiB;

    if (!pid) return developmentMemoryProblem(pressure, 0, ramMiB);

    const processes = read("/bin/ps", ["-axo", "pgid=,rss=,pid="]);
    const missing = "Cannot read resident memory for the Ngertiin process group.";

    if (!processes) return missing;
    const owned = [];
    let rssKiB = 0;

    for (const row of processes.split("\n")) {
      const match = /^(\d+)\s+(\d+)\s+(\d+)$/u.exec(row.trim());

      if (!match) return missing;
      if (Number(match[1]) !== pid) continue;
      rssKiB += Number(match[2]);
      owned.push({ pid: Number(match[3]), rssKiB: Number(match[2]) });
    }

    criticalSamples = pressure >= 4 ? criticalSamples + 1 : 0;
    // Checks yield immediately. Eight consecutive three-second readings give
    // a running API and renderer about 21 seconds from the first critical sample.
    const defer = session && criticalSamples < 8;
    const problem = developmentMemoryProblem(defer ? 0 : pressure, rssKiB / 1024, ramMiB);

    if (pressure !== previousPressure || problem) {
      previousPressure = pressure;
      console.warn("Ngertiin memory guard", JSON.stringify({
        at: new Date().toISOString(), pressure, criticalSamples, rssKiB,
        processes: owned.sort((a, b) => b.rssKiB - a.rssKiB).slice(0, 8),
      }));
    }

    return problem;
  };
}

export async function runGuardedDevelopment(
  cwd: string,
  executable: string,
  args: string[],
  readProblem = process.platform === "darwin" ? macMemoryMonitor(false) : undefined,
): Promise<number> {
  const before = readProblem?.();

  if (before) {
    console.error(`Ngertiin development startup stopped. ${before}`);

    return 1;
  }

  const detached = process.platform !== "win32";
  const child = spawn(executable, args, { cwd, detached, stdio: "inherit" });
  const exited = new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
  const signal = (name: NodeJS.Signals | 0): boolean => {
    if (!child.pid) return false;
    try {
      process.kill(detached ? -child.pid : child.pid, name);

      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if (code === "ESRCH") return false;
      if (code === "EPERM" && name === 0) return true;
      throw error;
    }
  };
  let stopping: Promise<void> | undefined;
  const stop = () => {
    if (stopping) return;
    stopping = (async () => {
      if (!signal("SIGTERM")) return;
      const deadline = Date.now() + 8_000;

      while (signal(0) && Date.now() < deadline) await Bun.sleep(200);
      signal("SIGKILL");
    })();
  };
  let memoryStop = false;
  const ticker = setInterval(() => {
    if (stopping) return;
    const problem = readProblem?.(child.pid);

    if (!problem) return;
    memoryStop = true;
    console.error(`Stopping Ngertiin development. ${problem}`);
    stop();
  }, 3_000);

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (detached) process.on("SIGHUP", stop);
  try {
    const code = await exited;

    return memoryStop ? 1 : code;
  } finally {
    clearInterval(ticker);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    if (detached) process.off("SIGHUP", stop);
    stop();
    await stopping;
  }
}

if (import.meta.main) {
  const session = process.argv[2] === "--session";
  const [cwd, executable, ...args] = process.argv.slice(session ? 3 : 2);

  if (!cwd || !executable) throw new Error("Expected a working directory and a development command.");
  const monitor = process.platform === "darwin" ? macMemoryMonitor(session) : undefined;
  const run = () => runGuardedDevelopment(cwd, executable, args, monitor);

  // Nested builds (e.g. Tauri packaging the renderer) share their parent's slot.
  if (session || process.env.NGERTIIN_BUILD_SLOT === "1") {
    process.exitCode = await run();
  } else {
    process.exitCode = await withBuildSlot(() => {
      if (process.platform === "darwin") process.env.NGERTIIN_BUILD_SLOT = "1";

      return run();
    });
  }
}
