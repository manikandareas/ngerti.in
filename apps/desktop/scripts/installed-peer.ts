import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Execute, installedApi } from "./installed-api";
import { run } from "./toolchain";

// A second service runs the real pre-Windows-project revision, with a
// separate database, private CA, account and desktop profile.
export async function checkPreviousService(
  client: { mode: (next: string) => Promise<void>; runAsync: Execute },
  teamId: string,
  folder: string,
) {
  const api = installedApi(client.runAsync, teamId);
  const rootPath = join(folder, "Previous API 雪");
  await mkdir(rootPath);
  await run(["git", "init", "-q", "-b", "main"], rootPath);
  await writeFile(join(rootPath, "Test.txt"), "Compatibility");
  await client.mode("device_bridge");
  const deviceId = await client.runAsync(
    "return (await window.ngertiinDesktop.localRuntime('status')).deviceId",
  );
  if (!deviceId) throw Error("The previous API lost the test device.");
  const name = "Compatibility";
  const bridge = await api<{ error?: { code: string } }>(
    "/agent/projects",
    {
      deviceId,
      rootPath: process.platform === "win32" ? "/test" : rootPath,
      name,
    },
    "POST",
    [409],
  );
  if (
    !["project_computer_unavailable", "project_computer_unsupported"].includes(
      bridge.error?.code ?? "",
    )
  )
    throw Error("A previous API failed the Bridge refusal check.");
  console.log("Verified that the previous API cannot execute through Bridge.");
  await client.mode("full_local_runtime");
  if (process.platform === "win32") {
    // The old path schema and the old host gate must both refuse.
    await api("/agent/projects", { deviceId, rootPath, name }, "POST", [400]);
    const result = await api<{ error?: { code: string } }>(
      "/agent/projects",
      { deviceId, rootPath: "/test", name },
      "POST",
      [409],
    );
    if (result.error?.code !== "project_computer_unsupported")
      throw Error("An older server did not refuse an unsupported Windows Project.");
    console.log("Verified previous API refusal for a new Windows Project before execution.");
  } else {
    const project = await api<{ id: string }>(
      "/agent/projects",
      { deviceId, rootPath, name },
      "POST",
      [200, 201],
    );
    const data = await api<{ paths: string[] }>(`/agent/projects/${project.id}/files`);
    if (!data.paths.includes("Test.txt"))
      throw Error("The previous API did not index the correct project.");
    console.log("Verified the installed client with a previous POSIX project API.");
  }
  await client.mode("client_only");
}
