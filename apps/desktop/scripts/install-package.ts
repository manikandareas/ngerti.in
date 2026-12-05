import { cp, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { native, run } from "./toolchain";
import { verifyPackage, verifyPackagedAppCopy } from "./verify-package";

export const packagedApp = join(native, "target/release/bundle/macos/Ngertiin.app");
export const installedApp = join(homedir(), "Applications/Ngertiin.app");

/** A failed copy/verification never replaces the user's existing application. */
export async function installDesktopPackage({
  source = packagedApp,
  destination = installedApp,
  legacyDestination = destination === installedApp
    ? join(homedir(), "Applications/Ngertiin Tauri.app")
    : undefined,
  verify = (app: string) =>
    app === source ? verifyPackage(join(app, "Contents")) : verifyPackagedAppCopy(source, app),
  beforeReplace = async () => {},
}: {
  source?: string;
  destination?: string;
  legacyDestination?: string;
  verify?: (app: string) => Promise<void>;
  beforeReplace?: () => Promise<void>;
} = {}) {
  await verify(source);
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(join(parent, ".ngertiin-install-"));
  const candidate = join(stage, basename(destination));
  const backup = join(stage, "previous.app");
  let previous: string | undefined;
  let replaced = false;
  let retainStage = false;
  try {
    await cp(source, candidate, {
      recursive: true,
      verbatimSymlinks: true,
      preserveTimestamps: true,
    });
    await verify(candidate);
    await beforeReplace();
    for (const existing of [destination, legacyDestination]) {
      if (!existing) continue;
      try {
        await rename(existing, backup);
        previous = existing;
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    try {
      await rename(candidate, destination);
      replaced = true;
      await verify(destination);
    } catch (error) {
      try {
        if (replaced) await rename(destination, candidate);
        if (previous) await rename(backup, previous);
      } catch (rollbackError) {
        retainStage = true;
        throw new Error(
          `Desktop installation failed; the installation files are retained at ${stage}.`,
          {
            cause: new AggregateError([error, rollbackError]),
          },
        );
      }
      throw error;
    }
  } finally {
    if (!retainStage) await rm(stage, { recursive: true, force: true });
  }
  return destination;
}

export async function quitInstalledDesktop() {
  await run([
    "/usr/bin/osascript",
    "-e",
    `
if application id "in.ngertiin.desktop.tauri" is running then
  tell application id "in.ngertiin.desktop.tauri" to quit
  repeat 40 times
    if application id "in.ngertiin.desktop.tauri" is not running then exit repeat
    delay 0.25
  end repeat
  if application id "in.ngertiin.desktop.tauri" is running then error "Ngertiin did not close."
end if`,
  ]);
}
