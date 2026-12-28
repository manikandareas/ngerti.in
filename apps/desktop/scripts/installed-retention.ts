import { stat } from "node:fs/promises";
import type { installedApi } from "./installed-api";
import { until } from "./installed-fixture";

type Checkout = { sid: string; base: string; binding: { path: string; workspaceId: string } };
type Retention = {
  managed: boolean;
  workspaceId: string;
  cleanupRevision: number;
  cleanupExcluded: boolean;
  state: string;
};
type Preview = { eligible: boolean; preview?: string };

// Only touch worktrees created in this run's disposable Git project. Re-read
// policy after each change. The second task contains uncommitted work.
export async function checkRetention(
  request: ReturnType<typeof installedApi>,
  clean: Checkout,
  dirty: Checkout,
) {
  const path = `${clean.base}/retention`;
  const state = () => request<Retention>(path);
  const before = await state();
  if (
    !before.managed ||
    before.workspaceId !== clean.binding.workspaceId ||
    before.state !== "ready"
  )
    throw Error("The isolated checkout was not registered.");
  const exclude = {
    action: "exclude",
    workspaceId: before.workspaceId,
    excluded: true,
    expectedRevision: before.cleanupRevision,
  };
  await request(path, exclude);
  await request(path, { ...exclude, excluded: false }, "POST", [409]);
  const changed = await state();
  if (!changed.cleanupExcluded || changed.cleanupRevision !== before.cleanupRevision + 1)
    throw Error("A stale cleanup preference was accepted.");
  await request(path, { ...exclude, excluded: false, expectedRevision: changed.cleanupRevision });
  await request(`${path}-preview`, undefined, "GET", [409]);

  const archive = (task: Checkout, archived: boolean) =>
    request(`/agent/conversations/${task.sid}/archive`, { archived }, "PATCH");
  await archive(dirty, true);
  const uncommitted = await request<Preview>(`${dirty.base}/retention-preview`);
  if (uncommitted.eligible || uncommitted.preview) throw Error("Uncommitted work was removable.");
  await archive(dirty, false);

  await archive(clean, true);
  const preview = await until("clean archived checkout", async () => {
    const next = await request<Preview>(`${path}-preview`, undefined, "GET", [200, 409]);
    return "eligible" in next && next;
  });
  if (!preview.eligible || !preview.preview) throw Error("A clean worktree could not be retained.");
  await request(path, { action: "remove", preview: "0".repeat(64) }, "POST", [409]);
  if (!(await stat(clean.binding.path)).isDirectory())
    throw Error("An invalid preview removed the checkout.");
  await request(path, { action: "remove", preview: preview.preview });
  const missing = await stat(clean.binding.path).then(
    () => false,
    (error) => error.code === "ENOENT",
  );
  if (!missing || (await state()).state !== "removed")
    throw Error("The approved removal was not confirmed.");
  await request(path, { action: "recreate" });
  if ((await state()).state !== "ready" || !(await stat(clean.binding.path)).isDirectory())
    throw Error("The task lost its retained checkout.");
  await archive(clean, false);
  console.log(
    "Verified cleanup preference, dirty refusal, preview binding, removal and re-creation.",
  );
}
