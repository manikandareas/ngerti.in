import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Execute, installedApi } from "./installed-api";
import { desktop } from "./toolchain";

const content = "Imported into one task · 雪";
type Upload = {
  groupId: string;
  files: { id: string; fileName: string; size: number; status: string }[];
};

export async function taskUpload(run: Execute, teamId: string) {
  const group = (await run(
    `
    const filePaths = await window.api.savePastedAttachments({
      files:[{name:"Document 日本.txt",type:"text/plain",bytes:new TextEncoder().encode(arguments[1])}]
    });
    const group=await window.api.fileTransferUpload({ teamId:arguments[0], filePaths });
    if (group.status!=="ready") return null;
    return {groupId:group.groupId,files: group.files.map(({id,fileName,size,status})=>({id,fileName,size,status}))};
  `,
    teamId,
    content,
  )) as Upload;
  if (!group?.files[0]?.id) throw Error("The task attachment was unavailable.");
  const { id: fileId, ...file } = group.files[0];
  return {
    messageId: crypto.randomUUID(),
    source: { groupId: group.groupId, fileId },
    part: {
      type: "data-attachment",
      data: { type: "transfer-upload", status: "ready", groupId: group.groupId, files: [file] },
    },
  };
}

type Task = {
  sid: string;
  base: string;
  binding: { path: string; workspaceId: string; computer: unknown };
};

export async function checkTaskFiles(
  run: Execute,
  teamId: string,
  projectId: string,
  task: Task,
  other: Task,
  upload: Awaited<ReturnType<typeof taskUpload>>,
  browser: boolean,
) {
  const request = installedApi(run, teamId);
  const expectedWorkspace = task.binding;
  const { base } = task;
  const path = "Document 日本.txt";
  const id = () => crypto.randomUUID();
  const source = { ...upload.source, messageId: upload.messageId };
  const url = `${base}/attachment`;
  const attempt = { ...source, path, operationId: id(), expectedWorkspace };
  await request(url, { ...attempt, expectedWorkspace: other.binding }, "POST", [409]);
  const result = await request<{ revision: string }>(url, attempt);
  const repeated = await request<{ revision: string }>(url, attempt);
  if (
    result.revision !== createHash("sha256").update(content).digest("hex") ||
    result.revision !== repeated.revision ||
    (await readFile(join(expectedWorkspace.path, path), "utf8")) !== content
  )
    throw Error("The task import did not preserve the attachment.");
  await request(url, { ...attempt, path: "other.txt" }, "POST", [409]);
  console.log("Verified task attachment scope, revision, import and idempotent retry.");
  const editors = await request<{ available: string[] }>(`${base}/editor`, {
    action: "applications",
    expectedWorkspace,
  });
  if (
    !Array.isArray(editors.available) ||
    (process.platform === "win32" && !editors.available.includes("File Explorer"))
  )
    throw Error("Task file browser unavailable.");
  const config = `/agent/projects/${projectId}`;
  const project = await request<{ revision: number }>(config);
  const build = { id: "build", name: "Build preview", command: "sh build.sh" };
  const saved = await request<{ revision: number }>(
    config,
    { expectedRevision: project.revision, settings: { actions: [build] } },
    "PATCH",
  );
  const action = {
    actionId: build.id,
    expectedWorkspace,
    expectedProjectRevision: saved.revision,
    operationId: id(),
  };
  await request(
    `${base}/action`,
    { ...action, expectedProjectRevision: project.revision },
    "POST",
    [409],
  );
  const response = await request<{ status: string; output: string }>(`${base}/action`, action);
  if (response.status !== "succeeded" || !response.output.includes("Created preview"))
    throw Error("The registered task build failed.");
  const html = await readFile(join(expectedWorkspace.path, "preview.html"), "utf8");
  if (!html.includes(content) || !html.includes("New revision · あ"))
    throw Error("Wrong build inputs.");
  console.log(
    "Verified editor discovery, stale build rejection and a build in the intended checkout.",
  );
  if (!browser) return;
  const built = await Bun.build({
    entrypoints: [join(desktop, "tests/native/project-preview.mjs")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!built.success || built.outputs.length !== 1)
    throw Error("Could not bundle the project preview client.");
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return new Response(html, { headers: { "content-type": "text/html;charset=utf-8" } });
    },
  });
  try {
    const result = await run(
      `${await built.outputs[0].text()}
      return await window.testPreview(arguments[0],arguments[1],arguments[2]);`,
      teamId,
      task,
      server.url.href,
    );
    if (result !== "verified") throw Error(`Task browser failed at ${result}.`);
    console.log(
      "Rendered the task build over a project browser socket, delegated and reclaimed control.",
    );
  } finally {
    await server.stop(true);
  }
}
