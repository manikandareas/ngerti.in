import { spawnSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { stopChild, until } from "./installed-fixture";
import { viewerScript } from "./installed-screen";

type Execute = (script: string, ...args: unknown[]) => Promise<unknown>;

export async function virtualDisplay(folder: string) {
  const number = randomInt(130, 250);
  if (existsSync(`/tmp/.X${number}-lock`) || existsSync(`/tmp/.X11-unix/X${number}`))
    throw Error("The disposable test display is already in use.");
  const display = `:${number}`;
  const env = { ...process.env, HOME: folder, XAUTHORITY: join(folder, "xauth"), DISPLAY: display };
  const cookie = randomBytes(16).toString("hex");
  const auth = spawnSync("xauth", ["-q"], {
    cwd: folder,
    env,
    input: `add ${display} . ${cookie}\n`,
    timeout: 3000,
  });
  if (auth.status !== 0) throw Error("Could not prepare the private X display.");
  const path = join(folder, "display.sock");
  const host = Bun.spawn(
    [
      "Xtigervnc",
      display,
      "-auth",
      env.XAUTHORITY,
      "-rfbport",
      "-1",
      "-rfbunixpath",
      path,
      "-rfbunixmode",
      "0600",
      "-SecurityTypes",
      "None",
      "-geometry",
      "420x300",
      "-nolisten",
      "tcp",
      "-noreset",
    ],
    {
      cwd: folder,
      env,
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  const close = () => stopChild(host);
  try {
    await until(
      "the private Xvnc Unix socket",
      async () => {
        if (host.exitCode !== null) throw Error("Xvnc did not start.");
        return (
          existsSync(path) &&
          spawnSync("xsetroot", ["-solid", "#ff00ff"], { env, timeout: 3000 }).status === 0
        );
      },
      12000,
    );
    return {
      close,
      pointed: () =>
        /^x:44 y:66 /.test(
          spawnSync("xdotool", ["getmouselocation"], {
            env,
            encoding: "utf8",
            timeout: 3000,
          }).stdout,
        ),
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function checkRemoteBox(
  folder: string,
  teamId: string,
  testTunnel: (command: object) => Promise<unknown>,
  execute: Execute,
  runAsync: Execute,
) {
  const box = process.env.NGERTIIN_TEST_BOX;
  if (box !== "1" && box !== "synthetic") return;
  const userId = await runAsync(`
    const status = await window.ngertiinDesktop.localRuntime("status");
    if (status.mode !== "client_only" || status.phase !== "stopped") return null;
    return (await (await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}})).json()).id;
  `);
  if (!userId) throw Error("The remote viewer must be a signed-in Thin Client.");
  const bundle = await viewerScript();
  const source = process.platform === "linux" && box === "1" ? await virtualDisplay(folder) : null;
  const probe = (step: string) => testTunnel({ userId, teamId, step });
  try {
    await probe("box-start");
    await runAsync(`${bundle}\nreturn true;`);
    await until(
      "the remote Box in the signed-in team",
      async () => runAsync("return await window.installedDisplay.open(arguments[0], true)", teamId),
      18000,
    );
    try {
      const check = (predicate: string) =>
        execute(`
        const state=window.installedDisplay.state();
        return !state?.closed && !state?.failed && !!(${predicate});`);
      await until(
        "a remote frame in the installed Thin Client",
        () => check("state.picture && window.installedDisplay.marker()>8000"),
        12000,
      );
      if (!(await check("state.control==='agent'")))
        throw Error("The remote viewer was not view-only.");
      await execute("window.installedDisplay.control('human')");
      await until("remote input takeover", () => check("state.control==='human'"), 8000);
      await execute("window.installedDisplay.point()");
      if (source)
        await until("the pointer on the separate Xvnc display", async () => source.pointed(), 6000);
      else await Bun.sleep(400);
      await probe("box-control");
    } finally {
      await execute("window.installedDisplay.close()");
    }
    await probe("box-close");
    console.log(
      `Verified Thin Client remote Box, view-only start, input and release on close (test Box, ${source ? "Xvnc" : "synthetic RFB"}).`,
    );
  } finally {
    await source?.close();
  }
}
