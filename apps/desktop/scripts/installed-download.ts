import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Execute } from "./installed-api";
import { until } from "./installed-fixture";

// Only a hosted runner or the test process's disposable Linux home may
// receive these downloads. Reopen both files outside the renderer.
export async function checkDownload(run: Execute, downloads: string, teamId: string) {
  if (process.platform !== "linux" && process.env.RUNNER_ENVIRONMENT !== "github-hosted") return;
  const base = `Report 雪 ${crypto.randomUUID()}`;
  const name = `${base}.txt`;
  const content = "Downloaded from the installed workspace · 日本.";
  const original = join(downloads, name);
  const copy = join(downloads, `${base} (1).txt`);
  await writeFile(original, "Preserve this file.", { flag: "wx" });
  try {
    const started = await run(
      `
      const [teamId,name,content] = arguments;
      const filePaths = await window.api.savePastedAttachments({
        files: [{name,type:"text/plain",bytes:new TextEncoder().encode(content)}]
      });
      const group = await window.api.fileTransferUpload({teamId,filePaths});
      const target = {teamId, groupId:group.groupId, fileId:group.files[0].id};
      return (await window.api.fileTransferDownloadOne(target)).saved === true;`,
      teamId,
      name,
      content,
    );
    if (!started) throw new Error("The workspace refused to start the download.");
    await until(
      "the completed Unicode download",
      async () => (await readFile(copy, "utf8").catch(() => null)) === content,
      15000,
    );
    if ((await readFile(original, "utf8")) !== "Preserve this file.")
      throw new Error("The workspace download overwrote an existing file.");
    console.log("Reopened the downloaded file and verified the original was unchanged.");
  } finally {
    await rm(original, { force: true });
    await rm(copy, { force: true });
  }
}
