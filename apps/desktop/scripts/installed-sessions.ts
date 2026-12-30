import { randomUUID } from "node:crypto";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Execute } from "./installed-api";

const input = "Preview the synthetic session · 雪";
const output = "Selected session only.";
function example(claude: boolean) {
  const rows = claude
    ? [
        { type: "user", isSidechain: false, message: { role: "user", content: input } },
        {
          type: "assistant",
          message: { role: "assistant", content: [{ type: "text", text: output }] },
        },
        { type: "user", isSidechain: true, message: { role: "user", content: "Unselected child" } },
      ]
    : [
        { type: "session_meta", payload: { source: "cli" } },
        {
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: input }],
          },
        },
        { type: "event_msg", payload: { type: "agent_message", message: output } },
      ];
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

export async function checkSessions(run: Execute, folder: string, teamId: string) {
  const windows = process.platform === "win32";
  if (windows && process.env.RUNNER_ENVIRONMENT !== "github-hosted")
    throw Error("Use Windows session fixtures only on a disposable hosted runner.");
  const home = windows ? homedir() : folder;
  let selection = "";
  for (const source of ["claude-code", "codex"]) {
    const claude = source === "claude-code";
    const directory = join(
      home,
      claude ? ".claude" : ".codex",
      claude ? "projects" : "sessions",
      "Installed account 日",
    );
    await mkdir(directory, { recursive: true });
    const log = join(directory, `rollout-${randomUUID()}.jsonl`);
    const contents = example(claude);
    await writeFile(log, contents, { flag: "wx" });
    const outcome = (await run(
      `
      const [source,teamId,contents,input,output]=arguments;
      const api=window.api;
      let stage="list";
      try{
        if(typeof api.listLocalAgentSessions!=="function")return {ok:false,stage:"reader unavailable"};
        const sessions=await api.listLocalAgentSessions(source);
        stage=sessions.length ? "match" : "empty";
        const session=sessions.find(s=>s.title===input && s.source===source);
        if(!session) throw Error();
        stage="selection"; if(session.path===session.id)throw Error();
        const id=session.id;
        stage="attachment";
        const blob=await window.ngertiinDesktop.localSessions("attach",source,id);
        if(await blob.text()!==contents)throw Error();
        stage="import";
        const imported=await api.agentImportLocalSession({teamId,source,id});
        stage="transcript";
        const {messages}=await api.agentGetConversation(imported.sessionId,teamId);
        if(messages.length!==2 || messages[0].role!=="user" || messages[0].parts[0].text!==input ||
          messages[1].role!=="assistant" || messages[1].parts[0].text!==output) throw Error();
        return {ok:true,id};
      }catch(error){
        const status=Number.isInteger(error.status)?error.status:"request";
        return {ok:false,stage:stage+" ("+status+")"};
      }
    `,
      source,
      teamId,
      contents,
      input,
      output,
    )) as { ok: boolean; stage: string; id: string };
    if (!outcome.ok) throw Error(`Local ${source} session failed at ${outcome.stage}.`);
    await appendFile(log, "\n");
    const fresh = await run(
      `
      const [source,id,input]=arguments;
      for(const action of ["read","attach"]){
        const accepted=await window.ngertiinDesktop.localSessions(action,source,id).then(()=>true,()=>false);
        if(accepted) return null;
      }
      const again=(await window.api.listLocalAgentSessions(source)).find(s=>s.title===input);
      if(!again || again.id===id)return null;
      await window.ngertiinDesktop.localSessions("read",source,again.id);
      return again.id;
    `,
      source,
      outcome.id,
      input,
    );
    if (typeof fresh !== "string") throw Error("The changed session needs a fresh selection.");
    selection = fresh;
    console.log(`Verified selected ${source} transcript, exact attachment bytes and file change.`);
  }

  const name = "installed-test-skill";
  const skill = join(home, ".claude", "skills", name);
  await mkdir(skill, { recursive: true });
  await writeFile(
    join(skill, "SKILL.md"),
    `---\nname: ${name}\ndescription: Desktop test only.\n---\nSynthetic example.\n`,
    { flag: "wx" },
  );
  await writeFile(join(home, ".claude", "CLAUDE.md"), "Use the installed example.", { flag: "wx" });
  const state = await run(
    `
    const [team,name]=arguments;
    const api=window.api;
    let stage="status";
    try{
      const initial=await api.localSetupStatus(team);
      if(initial.autoSync || !initial.claudeMdChars || !initial.folders.some(f=>f.skills===1)) throw Error();
      stage="sync";
      const report=await api.localSetupSync(team);
      stage="personal skill";
      if(report.failed.length || !report.syncedSkills || report.uploadedFiles!==1 || report.instruction!=="synced")throw Error();
      stage="source";
      const sources=await api.localSetupSources(team);
      if(!sources[name])throw Error();
      stage="repeat";
      const next=await api.localSetupSync(team);
      if(next.failed.length || next.uploadedFiles)throw Error();
      stage="watcher";
      await api.localSetupSetAutoSync(team,true);
      if(!(await api.localSetupStatus(team)).autoSync) throw Error();
      await api.localSetupSetAutoSync(team,false);
      if((await api.localSetupStatus(team)).autoSync)throw Error();
      return "ok";
    }catch{return stage}
  `,
    teamId,
    name,
  );
  if (state !== "ok") throw Error(`Setup sync failed at ${state}.`);
  console.log("Verified personal setup sync, repeat sync and watcher controls.");
  return async () => {
    const accepted = await run(
      `
      return window.ngertiinDesktop.localSessions("read","codex",arguments[0]).then(()=>true,()=>false);
    `,
      selection,
    );
    if (accepted !== false) throw Error("The switched account reused a previous selection.");
    console.log("Account switch invalidated the previous session selection.");
  };
}
