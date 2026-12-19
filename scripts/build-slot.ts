import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

// Share a single slot across independent validation commands and the build
// phase of desktop startup. A running chat never holds the slot.
export async function withBuildSlot<T>(
  run: () => Promise<T>,
  cancelled = () => false,
  directory = join(import.meta.dir, "../.dev"),
): Promise<T | undefined> {
  if (process.platform !== "darwin") return run();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const fd = openSync(join(directory, "build.lock"), "a", 0o600);

  try {
    let waiting = false;

    while (!cancelled()) {
      // macOS lockf locks the inherited descriptor. Closing our copy releases
      // it even after an interrupted build. Never unlink a lock with waiters.
      const lock = spawnSync("/usr/bin/lockf", ["-s", "-t", "0", "3"], {
        stdio: ["ignore", "ignore", "inherit", fd],
      });

      if (lock.status === 0) return await run();
      if (lock.status !== 75) throw lock.error ?? new Error("Cannot lock the Ngertiin build slot.");
      if (!waiting) console.error("Waiting for another Ngertiin build or check to finish.");
      waiting = true;
      await Bun.sleep(500);
    }
  } finally {
    closeSync(fd);
  }
}
