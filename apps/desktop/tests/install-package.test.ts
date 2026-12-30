import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installDesktopPackage } from "../scripts/install-package";
import { verifyPackagedAppCopy } from "../scripts/verify-package";

async function fixture(
  action: (source: string, destination: string, parent: string) => Promise<void>,
) {
  const temporary = await mkdtemp(join(tmpdir(), "ngertiin-install-test-"));
  try {
    const source = join(temporary, "build/Ngertiin.app");
    const parent = join(temporary, "Applications");
    const destination = join(parent, "Ngertiin.app");
    await mkdir(source, { recursive: true });
    await mkdir(destination, { recursive: true });
    await writeFile(join(source, "version"), "current");
    await writeFile(join(destination, "version"), "previous");
    await action(source, destination, parent);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function verifyCurrent(app: string) {
  if ((await readFile(join(app, "version"), "utf8")) !== "current")
    throw new Error("The candidate is not current.");
}

test("local installation replaces the old app only after the new copy is verified", async () => {
  await fixture(async (source, destination, parent) => {
    const checks: string[] = [];
    await expect(
      installDesktopPackage({
        source,
        destination,
        verify: async (app) => {
          await verifyCurrent(app);
          checks.push(app);
        },
        beforeReplace: async () => {
          expect(checks).toHaveLength(2);
          expect(await readFile(join(destination, "version"), "utf8")).toBe("previous");
        },
      }),
    ).resolves.toBe(destination);
    expect(await readFile(join(destination, "version"), "utf8")).toBe("current");
    expect(checks.at(-1)).toBe(destination);
    expect(await readdir(parent)).toEqual(["Ngertiin.app"]);
  });
});

test("the old app remains untouched when verification of the staged copy fails", async () => {
  await fixture(async (source, destination, parent) => {
    await expect(
      installDesktopPackage({
        source,
        destination,
        verify: async (app) => {
          await verifyCurrent(app);
          if (app !== source) throw new Error("Fixture copy failed verification");
        },
        beforeReplace: async () => {
          throw new Error("Should not close the previous app");
        },
      }),
    ).rejects.toThrow("Fixture copy failed verification");
    expect(await readFile(join(destination, "version"), "utf8")).toBe("previous");
    expect(await readdir(parent)).toEqual(["Ngertiin.app"]);
  });
});

test("failed verification after replacement restores the last installed app", async () => {
  await fixture(async (source, destination, parent) => {
    await expect(
      installDesktopPackage({
        source,
        destination,
        verify: async (app) => {
          await verifyCurrent(app);
          if (app === destination) throw new Error("Fixture installed verification failed");
        },
      }),
    ).rejects.toThrow("Fixture installed verification failed");
    expect(await readFile(join(destination, "version"), "utf8")).toBe("previous");
    expect(await readFile(join(source, "version"), "utf8")).toBe("current");
    expect(await readdir(parent)).toEqual(["Ngertiin.app"]);
  });
});

test("installation copy verification covers both native bytes and executable permissions", async () => {
  await fixture(async (source, destination) => {
    await writeFile(join(destination, "version"), "current");
    for (const app of [source, destination]) {
      await mkdir(join(app, "Contents/MacOS"), { recursive: true });
      await writeFile(join(app, "Contents/MacOS/ngertiin-desktop"), "native-new", { mode: 0o755 });
    }
    const installedBinary = join(destination, "Contents/MacOS/ngertiin-desktop");
    await expect(verifyPackagedAppCopy(source, destination)).resolves.toBeUndefined();
    await writeFile(installedBinary, "native-old");
    await expect(verifyPackagedAppCopy(source, destination)).rejects.toThrow(
      "Contents/MacOS/ngertiin-desktop",
    );
    await writeFile(installedBinary, "native-new");
    if (process.platform === "win32") return;
    await chmod(installedBinary, 0o644);
    await expect(verifyPackagedAppCopy(source, destination)).rejects.toThrow(
      "Contents/MacOS/ngertiin-desktop",
    );
  });
});

test("renaming the application replaces the legacy bundle only after the new copy verifies", async () => {
  await fixture(async (source, destination, parent) => {
    const legacyDestination = join(parent, "Ngertiin Tauri.app");
    await rename(destination, legacyDestination);
    await expect(
      installDesktopPackage({
        source,
        destination,
        legacyDestination,
        verify: async (app) => {
          await verifyCurrent(app);
          if (app === destination) throw new Error("Fixture verification failed");
        },
      }),
    ).rejects.toThrow("Fixture verification failed");
    expect(await readFile(join(legacyDestination, "version"), "utf8")).toBe("previous");
    await expect(
      installDesktopPackage({ source, destination, legacyDestination, verify: verifyCurrent }),
    ).resolves.toBe(destination);
    expect(await readdir(parent)).toEqual(["Ngertiin.app"]);
    expect(await readFile(join(destination, "version"), "utf8")).toBe("current");
  });
});
