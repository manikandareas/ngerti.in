import { spawn, spawnSync } from "node:child_process";
import { totalmem } from "node:os";

const MiB = 1024 ** 2;

export function developmentMemoryProblem(
  pressure: number,
  rssMiB: number,
  ramMiB: number,
): string | undefined {
  if (pressure >= 4) {
    return "macOS memory pressure is critical.";
  }
  if (rssMiB >= Math.min(ramMiB / 2, 10 * 1024)) {
    return `The Ngertiin development process group reached ${Math.round(rssMiB)} MiB resident memory.`;
  }
}

function readMemoryCommand(path: string, args: string[]): string | undefined {
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = spawnSync(path, args, { encoding: "utf8", timeout: 2500 });

    if (result.status === 0) return result.stdout.trim();
  }

  return undefined;
}

export function readMacMemoryProblem(pid?: number, read = readMemoryCommand): string | undefined {
  const sysctl = read(
    "/usr/sbin/sysctl",
    ["-n", "kern.memorystatus_vm_pressure_level"],
  );

  if (!sysctl || !/^\d+$/u.test(sysctl.trim()))
    return "Cannot read macOS memory pressure.";
  const ramMiB = totalmem() / MiB;
  const hostProblem = developmentMemoryProblem(Number(sysctl), 0, ramMiB);

  if (hostProblem || !pid) return hostProblem;

  const processes = read("/bin/ps", ["-axo", "pgid=,rss="]);
  const missingProcessMemory = "Cannot read resident memory for the Ngertiin process group.";

  if (!processes) return missingProcessMemory;
  let rssKiB = 0;

  for (const row of processes.split("\n")) {
    const match = /^(\d+)\s+(\d+)$/u.exec(row.trim());

    if (!match) return missingProcessMemory;
    if (Number(match[1]) === pid) rssKiB += Number(match[2]);
  }

  return developmentMemoryProblem(0, rssKiB / 1024, ramMiB);
}

export async function runGuardedDevelopment(
  cwd: string,
  executable: string,
  args: string[],
  readProblem = (pid?: number) =>
    process.platform === "darwin" ? readMacMemoryProblem(pid) : undefined,
): Promise<number> {
  const before = readProblem();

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
    const problem = readProblem(child.pid);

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
  const [, , cwd, executable, ...args] = process.argv;

  if (!cwd || !executable) throw new Error("Expected a working directory and a development command.");
  process.exitCode = await runGuardedDevelopment(cwd, executable, args);
}
