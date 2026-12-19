import { rm } from "node:fs/promises";
import { join } from "node:path";
import { withBuildSlot } from "../../../scripts/build-slot";
import { developmentLaunchTarget } from "./dev-bundle";
import { prepareRuntime } from "./prepare-runtime";
import { desktopHome, loadProfile, privateJson } from "./profile";
import { verifyRendererResponse } from "./renderer-identity";
import { cargo, native, toolchainEnv } from "./toolchain";

const profile = loadProfile();
const url =
  process.env.NGERTIIN_DESKTOP_VITE_URL ??
  `http://127.0.0.1:${process.env.NGERTIIN_PRODUCT_WEB_PORT ?? "8331"}`;
const endpoint = new URL(url);
if (
  endpoint.protocol !== "http:" ||
  endpoint.hostname !== "127.0.0.1" ||
  endpoint.username ||
  endpoint.password
)
  throw new Error("The renderer endpoint must use IPv4 loopback HTTP.");
const renderer = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(2000) }).catch(
  () => undefined,
);
if (!renderer?.ok) {
  await renderer?.body?.cancel();
  throw new Error(`Start the renderer with bun run dev:web (${url}).`);
}
if (process.env.NGERTIIN_DESKTOP_LEGACY_RENDERER === "1") await renderer.body?.cancel();
else await verifyRendererResponse(renderer, url);
let child: ReturnType<typeof Bun.spawn> | undefined;
let closing = false;
const close = () => {
  closing = true;
  child?.kill("SIGTERM");
};
process.on("SIGINT", close);
process.on("SIGTERM", close);
try {
  await withBuildSlot(
    async () => {
      await prepareRuntime();
      if (closing) return;
      child = Bun.spawn([cargo, "build"], {
        cwd: native,
        env: toolchainEnv,
        stdout: "inherit",
        stderr: "inherit",
      });
      const compiled = await child.exited;
      if (compiled && !closing) throw new Error("The desktop build failed.");
    },
    () => closing,
  );
  if (!closing) {
    const target = await developmentLaunchTarget();
    if (!closing && target) {
      const desktopEnv = {
        NGERTIIN_SAME_DEVICE_CREDENTIALS: process.env.NGERTIIN_SAME_DEVICE_CREDENTIALS,
        NGERTIIN_REPORT_CA: process.env.NGERTIIN_REPORT_CA,
        NGERTIIN_DESKTOP_HOME: desktopHome(),
        NGERTIIN_PRIVATE_CREDENTIAL_DEVICE: process.env.NGERTIIN_PRIVATE_CREDENTIAL_DEVICE,
        NGERTIIN_PROTECTED_REPORT_URL: process.env.NGERTIIN_PROTECTED_REPORT_URL,
        NGERTIIN_DESKTOP_VITE_URL: url,
        NGERTIIN_DESKTOP_SESSION_NODE: Bun.which("node") ?? undefined,
      };
      const launchId = crypto.randomUUID();
      const macEnv = {
        ...Object.fromEntries(
          ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "TERM", "SHELL"].map((key) => [
            key,
            process.env[key],
          ]),
        ),
        PATH: toolchainEnv.PATH,
        ...desktopEnv,
        NGERTIIN_DESKTOP_LAUNCHER_PID: String(process.pid),
        NGERTIIN_DESKTOP_LAUNCH_ID: launchId,
      };
      const mac = process.platform === "darwin";
      const command = mac
        ? [
            "/usr/bin/open",
            "-n",
            "-a",
            target,
            ...Object.entries(macEnv).flatMap(([key, value]) =>
              value === undefined ? [] : ["--env", `${key}=${value}`],
            ),
          ]
        : [target];
      child = Bun.spawn(command, {
        cwd: native,
        env: mac ? macEnv : { ...toolchainEnv, ...desktopEnv },
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      console.log(`Opening account-authenticated Tauri client on port ${profile.uiPort}.`);
      const exited = await child.exited;
      process.exitCode = closing ? 0 : exited;
      if (mac && !exited && !closing) {
        const receipt = join(
          desktopEnv.NGERTIIN_DESKTOP_HOME,
          `development-launch-${launchId}.json`,
        );
        let pid: number | undefined;
        try {
          const deadline = Date.now() + 30_000;
          while (!closing && Date.now() < deadline) {
            try {
              const record = privateJson<{ pid: number }>(receipt);
              if (!Number.isSafeInteger(record.pid) || record.pid <= 1) {
                throw new Error("The desktop application returned an invalid process ID.");
              }
              pid = record.pid;
              break;
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            }
            await Bun.sleep(100);
          }
          if (!closing && pid === undefined) {
            throw new Error("The desktop application did not finish starting.");
          }
          while (!closing && pid !== undefined) {
            try {
              process.kill(pid, 0);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === "ESRCH") break;
              throw error;
            }
            await Bun.sleep(250);
          }
        } finally {
          if (closing && pid !== undefined) {
            try {
              process.kill(pid, "SIGTERM");
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
                console.error("Could not stop the development desktop.", error);
                process.exitCode = 1;
              }
            }
          }
          await rm(receipt, { force: true });
        }
      }
    }
  }
} finally {
  process.off("SIGINT", close);
  process.off("SIGTERM", close);
}
