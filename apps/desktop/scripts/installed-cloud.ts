import { readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Execute } from "./installed-api";
import { desktop, root, run } from "./toolchain";

// A new team on a local, disposable Cloud API. Keep the bytes and
// the destination outside the renderer. The driver only sees IDs, counts and statuses.
export async function checkCloudExport(execute: Execute, team: string, app: string, home: string) {
  const windows = process.platform === "win32";
  if (
    process.env.NGERTIIN_TEST_DISPLAY !== "1" ||
    (windows && process.env.RUNNER_ENVIRONMENT !== "github-hosted")
  )
    throw Error("A dedicated test desktop is required.");
  const file = join(home, windows ? "fixture-export.zip" : "ngertiin-private-export.zip");
  if (await Bun.file(file).exists()) throw Error("The export destination must be fresh.");
  const plan = (await execute(
    `
    const team = arguments[0];
    await window.ngertiinDesktop.trayScope(team);
    const response = await fetch("/_workspace/teams/" + team + "/cloud/exports", {
      method: "POST",
      headers: { "x-ngertiin-client": "workspace", "content-type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({scope:"private_conversations"})
    });
    if (!response.ok) return response.status;
    const {id,conversations} = await response.json();
    return {id,conversations};
  `,
    team,
  )) as number | { id: string; conversations: number };
  if (typeof plan === "number" || !/^[0-9a-f-]{36}$/i.test(plan.id)) {
    if (typeof plan === "number") console.error("Export creation status", plan);
    throw Error("The isolated Cloud API did not prepare an export.");
  }
  const save = (teamId: string) =>
    execute(
      `
    const result = await window.ngertiinDesktop.saveCloudExport(arguments[0],arguments[1],AbortSignal.timeout(30000));
    return result.status;
  `,
      teamId,
      plan.id,
    );
  if ((await save("0".repeat(24))) !== 401)
    throw Error("The export accepted a different workspace.");
  for (const action of ["cancel", "save"]) {
    const picker = join(
      desktop,
      "tests/native",
      windows ? "export-window.ps1" : "export-window.sh",
    );
    const helper = windows
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-File"]
      : ["bash"];
    const [status] = await Promise.all([save(team), run([...helper, picker, app, home, action])]);
    if (status !== (action === "cancel" ? 204 : 201)) {
      if (typeof status === "number") console.error("Native export response", action, status);
      throw Error("Unexpected private export status.");
    }
    if (action === "cancel" && (await Bun.file(file).exists()))
      throw Error("Cancelled export wrote a file.");
  }
  const { unzipSync } = createRequire(join(root, "apps/server/package.json"))("fflate");
  if (!(await Bun.file(file).exists())) {
    console.error("Export missing from the selected directory", {
      repeatedExtension: await Bun.file(`${file}.zip`).exists(),
      defaultName: await Bun.file(join(home, "ngertiin-private-export.zip")).exists(),
    });
    throw Error("The selected export was not found.");
  }
  const zip = unzipSync(await readFile(file));
  const manifest = JSON.parse(new TextDecoder().decode(zip["export.json"]));
  const chats = Object.keys(zip).filter(
    (path) => path.startsWith("conversations/") && path.endsWith("/conversation.md"),
  );
  if (
    manifest.version !== 1 ||
    manifest.conversations !== plan.conversations ||
    chats.length !== plan.conversations ||
    manifest.files !== 0
  )
    throw Error("The saved export does not match the disposable team.");
  await rm(file);
  console.log(
    "Private Cloud export refused another team, cancelled cleanly and saved a verified ZIP.",
  );
}
