// Exercise the account gateway and the actual packaged host. This test has
// an empty profile with no AI connection and makes no provider calls.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { type Execute, installedApi } from "./installed-api";
import { until } from "./installed-fixture";
import { checkTaskFiles, taskUpload } from "./installed-project-files";
import { checkRetention } from "./installed-retention";
import { desktop } from "./toolchain";

type Files = { files: { path: string }[] };
type Task = {
  workspace?: { state: string; path: string; workspaceId: string; projectId: string };
  runtimeId: string;
  messages: { role: string; parts: { text?: string }[] }[];
  activeRun?: unknown;
};
type FileContent = { text: string; revision: string };
type Checkpoint = { id: string; state: string; streamId: string };

const id = () => crypto.randomUUID();

export async function checkTasks(
  run: Execute,
  teamId: string,
  root: string,
  projectId: string,
  browser: boolean,
) {
  const request = installedApi(run, teamId);
  const { id: ownerId } = await request<{ id: string }>("/auth/me");
  const { deviceId } = (await run(
    "return await window.ngertiinDesktop.localRuntime('status')",
  )) as { deviceId: string };
  const runtimeId = `local_${ownerId}_${deviceId}_opencode`;
  const computer = { ownerId, deviceId };
  const upload = await taskUpload(run, teamId);
  async function create(attach = false) {
    const sid = id();
    const route = `/agent/conversations/${sid}`;
    const streamId = id();
    const sent = await request<{ fixture?: boolean }>(
      "/agent/chat",
      {
        id: sid,
        streamId,
        teamId,
        runtimeId,
        agentRuntime: "opencode",
        workspace: { kind: "folder", projectId, path: root, selection: { mode: "worktree" } },
        messages: [
          {
            id: attach ? upload.messageId : id(),
            role: "user",
            parts: [
              { type: "text", text: "Installed task fixture, without a model." },
              ...(attach ? [upload.part] : []),
            ],
          },
        ],
      },
      "POST",
      [200, 202],
    );
    if (!sent?.fixture)
      throw new Error("The offline ACP response did not stream through the gateway.");
    const workspace = await until(
      "a task checkout and its saved response",
      async () => {
        const detail = await request<Task>(route);
        if (detail.workspace?.state === "failed") throw Error("Installed task preparation failed.");
        if (detail.activeRun || detail.workspace?.state !== "ready") return false;
        if (detail.workspace.projectId !== projectId || detail.runtimeId !== runtimeId)
          throw Error("The task changed project or execution host.");
        const reply = detail.messages
          .filter((m) => m.role === "assistant")
          .flatMap((m) => m.parts.map((p) => p.text))
          .join("");
        return reply.includes("Installed fixture completed.") && detail.workspace;
      },
      45000,
    );
    const { path, workspaceId } = workspace;
    if (!path || !workspaceId || path === root || !path.includes("project-worktrees"))
      throw new Error("Unexpected checkout.");
    return {
      sid,
      streamId,
      base: `${route}/project-workspace`,
      binding: { path, workspaceId, computer },
    };
  }
  const task = await create(true);
  const checkpoint = await until("a completed ACP task checkpoint", async () => {
    const runs = await request<Checkpoint[]>(`${task.base}/runs`);
    return runs.find((item) => item.streamId === task.streamId && item.state === "ready");
  });
  console.log("Verified offline OpenCode ACP streaming, saved reply and task checkpoint.");
  const other = await create();
  if (task.binding.path === other.binding.path)
    throw Error("Two tasks shared an isolated checkout.");
  const note = "Notes 日本.txt";
  const get = (base: string) =>
    request<FileContent>(`${base}/file?path=${encodeURIComponent(note)}`);
  const original = await get(task.base);
  if (!original.revision || original.text.replaceAll("\r", "") !== "Local fixture\n")
    throw Error("Unexpected original revision.");
  const edit = {
    path: note,
    expectedRevision: original.revision,
    text: "New revision · あ\r\n",
    expectedWorkspace: task.binding,
  };
  await request(`${task.base}/file`, { ...edit, operationId: id() });
  await request(
    `${task.base}/file`,
    { ...edit, text: "Stale edit", operationId: id() },
    "POST",
    [409],
  );
  const updated = await get(task.base);
  if (
    updated.text !== edit.text ||
    (await get(other.base)).text !== original.text ||
    (await readFile(join(root, note), "utf8")).replaceAll("\r", "") !== "Local fixture\n"
  )
    throw Error("Checkout isolation or revision guard failed.");
  console.log(
    "Two installed Code Tasks kept independent Unicode edits and rejected a stale revision.",
  );
  await checkTaskFiles(run, teamId, projectId, task, other, upload, browser);
  const built = await Bun.build({
    entrypoints: [join(desktop, "tests/native/terminal.mjs")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!built.success || built.outputs.length !== 1)
    throw Error("Could not bundle the terminal test.");
  const terminal = await run(
    `${await built.outputs[0].text()}
return await window.testTerminal(...Array.from(arguments).slice(0,3));`,
    teamId,
    task,
    process.platform === "win32",
  );
  if (terminal !== "verified") throw Error(`Installed terminal failed at ${terminal}.`);
  if ((await request<FileContent>(`${task.base}/file?path=terminal.txt`)).text !== "Hello 世界")
    throw Error("The terminal wrote to a different checkout.");
  console.log(
    "Verified the packaged terminal, UTF-8, resize, checkout lock, replay, Ctrl-C and nonzero exit.",
  );
  if (await stat(join(root, "terminal.txt")).catch(() => null))
    throw Error("Unexpected root mutation.");
  const base = task.base;
  const matches = await request<{ entries: { path: string }[] }>(
    `${base}/search?query=revision&content=1`,
  );
  const diff = await request<Files>(`${base}/diff?mode=working`);
  if (!matches.entries.some((x) => x.path === note) || !diff.files.some((x) => x.path === note))
    throw Error("The working change was not searchable or reviewable.");
  const draft = "Unsaved work in the second checkout";
  await request(`${other.base}/file`, {
    ...edit,
    expectedWorkspace: other.binding,
    text: draft,
    operationId: id(),
  });
  const preview = await request<Files & { restoreId: string }>(`${base}/restore-preview`, {
    source: "run",
    runId: checkpoint.id,
    stage: "start",
  });
  if (![note, "terminal.txt"].every((path) => preview.files.some((x) => x.path === path)))
    throw Error("Incomplete restore preview.");
  await request(`${base}/restore`, { restoreId: preview.restoreId });
  if (
    (await get(base)).text !== original.text ||
    (await stat(join(task.binding.path, "terminal.txt")).catch(() => null))
  )
    throw Error("Restore missed a checkout change.");
  const undo = await request<{ restoreId: string }>(`${base}/restore-preview`, {
    source: "backup",
    restoreId: preview.restoreId,
  });
  await request(`${base}/restore`, { restoreId: undo.restoreId });
  if ((await get(base)).text !== edit.text || (await get(other.base)).text !== draft)
    throw Error("Restore changed unrelated work.");
  const status = await request<Files & { revision: string }>(`${base}/git`);
  if (!status.revision || !status.files.some((x) => x.path === note))
    throw Error("Missing Git change.");
  await request(`${base}/git`, {
    operationId: id(),
    action: "commit",
    expectedWorkspace: task.binding,
    expectedRevision: status.revision,
    message: "Disposable task change",
    all: true,
  });
  if ((await request<Files>(`${base}/git`)).files.length)
    throw Error("The task did not commit cleanly.");
  console.log(
    "Verified content search, Git diff, restore preview, restore, undo and isolated commit.",
  );
  return async () => {
    if ((await get(base)).text !== edit.text || (await get(other.base)).text !== draft)
      throw Error("Restart changed a task checkout.");
    const retention = async () => {
      const clean = await create();
      if ([task.binding.path, other.binding.path].includes(clean.binding.path))
        throw Error("Cleanup requires an independent checkout.");
      await checkRetention(request, clean, other);
      if (
        (await get(clean.base)).text !== original.text ||
        (await get(base)).text !== edit.text ||
        (await get(other.base)).text !== draft
      )
        throw Error("Retention changed an unrelated task or the restored base.");
      return clean.sid;
    };
    console.log(
      "The restarted host reopened both tasks with committed and uncommitted work intact.",
    );
    return { path: task.binding.path, retention };
  };
}
