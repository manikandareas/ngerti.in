import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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

export async function checkLinkedFiles(
  run: Execute,
  { home, origin }: { home: string; origin: string },
  teamId: string,
) {
  const owner = await run(`
    const response = await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}});
    return (await response.json()).id;`);
  if (typeof owner !== "string" || !/^[a-f0-9]{24}$/i.test(owner))
    throw Error("Missing test owner.");
  const account = createHash("sha256").update(`${origin}\0${owner}`).digest("hex");
  const folder = `Samples 雪 ${crypto.randomUUID()}`;
  const path = join(home, "local-runtime", account, "users", owner, "workspace", folder);
  const name = "Test 日本.txt";
  const relative = `/workspace/${folder}/${name}`;
  const file = join(path, name);
  await mkdir(path, { recursive: true, mode: 0o700 });
  await writeFile(file, "12345 first", { flag: "wx", mode: 0o600 });
  const selection = await run(
    `
    const [team,path,absolute] = arguments;
    const api = window.api;
    const bridge = window.ngertiinDesktop;
    for (const source of [path,absolute]) {
      const read = await bridge.linkedWorkspaceFile(source,"read");
      if (!read.ok || atob((await read.json()).data) !== "12345 first") return false;
    }
    if ((await bridge.linkedWorkspaceFile(path,"openHtml")).status !== 415) return false;
    const data = await api.atlasReadLinkedFile(team,"unused","unused",path);
    const record = await api.atlasTransferLinkedFile(team,"unused","unused",path);
    if(data.origin!=="this-computer" || record.origin!==data.origin) return false;
    const reply = await fetch(record.url,{headers:{Range:"bytes=1-3"}});
    if(reply.status!==206 || (await reply.text())!=="234") return false;
    return record.url;`,
    teamId,
    relative,
    file.replaceAll("\\", "/"),
  );
  if (typeof selection !== "string" || !selection.startsWith("/_workspace/desktop-file-bytes/"))
    throw Error("Installed preview failed at linked workspace file.");
  await rename(file, join(path, "previous.txt"));
  await writeFile(file, "Replacement", { flag: "wx", mode: 0o600 });
  const next = await run(
    `
    const [url,team,path] = arguments;
    if((await fetch(url,{cache:"no-store"})).status!==404) return false;
    const record = await window.api.atlasTransferLinkedFile(team,"unused","unused",path);
    if((await (await fetch(record.url)).text())!=="Replacement") return false;
    return record.url;`,
    selection,
    teamId,
    relative,
  );
  if (typeof next !== "string" || next === selection)
    throw Error("Installed preview failed at replacement.");
  console.log(
    "Verified linked file paths, range reads, HTML refusal and replacement invalidation.",
  );
  return async () => {
    const valid = await run(
      `
      const [url,path] = arguments;
      const scope = await window.ngertiinDesktop.linkedWorkspaceFile(path,"read");
      const response = await fetch(url,{cache:"no-store"});
      return scope.status === 404 && [401,403,404].includes(response.status);`,
      next,
      relative,
    );
    if (!valid) throw Error("Installed preview failed at account switch.");
    console.log("Account switch invalidated the linked file selection.");
  };
}
