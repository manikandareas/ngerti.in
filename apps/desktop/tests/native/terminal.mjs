// In the installed webview, use the same terminal client and replay cache as
// the terminal panel. Only fixed test outcomes may cross into the CI log.
import {
  terminalStreams as api,
  detachTerminal,
} from "../../../web/src/workspace-terminal-streams.ts";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

window.testTerminal = async (teamId, { sid, binding }, windows) => {
  const id = crypto.randomUUID();
  const target = {
    teamId,
    sessionId: sid,
    expectedWorkspace: binding,
    projectWorkspace: true,
    persistent: true,
    shell: "sh",
  };
  let output = "",
    detached = false,
    replayed = false,
    exit,
    stage = "connect";
  const stop = api.onLocalTerminalEvent((event) => {
    if (event.id !== id) return;
    if (event.type === "data") output += event.data;
    if (event.type === "exit") exit = event.code;
    if (event.type === "detached") detached = true;
    if (event.type === "replayed") replayed = event.resumed;
  });
  const input = (data) => api.localTerminalInput(id, data);
  const send = (cmd) => input(`${cmd}\r`);
  const wait = async (ok) => {
    for (let n = 0; n < 125; n++) {
      if (ok()) return;
      if (exit !== undefined) break;
      await pause(80);
    }
    throw Error("Terminal condition not met.");
  };
  try {
    await api.localTerminalStart(id, 80, 24, target);
    await api.localTerminalReplay(id);
    stage = "prompt";
    await wait(() => output.length > 0);
    stage = "write";
    await send("printf 'Hello 世界' > terminal.txt; printf 'first%s\\n' _DONE");
    await wait(() => output.includes("first_DONE"));
    stage = "resize";
    await api.localTerminalResize(id, 101, 37);
    await pause(350);
    if (!windows) {
      await send("stty size");
      await wait(() => output.includes("37 101"));
    }
    stage = "branch lock";
    const url = `/_workspace/agent/conversations/${sid}/project-workspace/git?teamId=${teamId}`;
    const blocked = await fetch(url, {
      method: "POST",
      headers: { "x-ngertiin-client": "workspace", "content-type": "application/json" },
      body: JSON.stringify({
        operationId: crypto.randomUUID(),
        expectedWorkspace: binding,
        action: "switch",
        branch: "terminal-test",
      }),
    });
    if (blocked.status !== 409 || (await blocked.json()).error.code !== "project_terminal_active")
      return stage;
    stage = "detach";
    detachTerminal(id);
    await wait(() => detached);
    await pause(500);
    stage = "reconnect";
    output = "";
    await api.localTerminalStart(id, 101, 37, { ...target, reconnect: true });
    await api.localTerminalReplay(id);
    await wait(() => replayed && output.includes("first_DONE"));
    stage = "interrupt";
    await send("printf 'started%s\\n' _WAIT; sleep 45");
    await wait(() => output.includes("started_WAIT"));
    await pause(300);
    await input("\x03");
    await pause(500);
    await send("printf 'interrupted%s\\n' _OK");
    await wait(() => output.includes("interrupted_OK"));
    stage = "exit";
    await send("exit 7");
    await wait(() => exit === 7);
    return "verified";
  } catch {
    return exit === undefined ? stage : `${stage} (exit ${exit})`;
  } finally {
    stop();
    if (exit === undefined) await api.localTerminalClose(id).catch(() => {});
  }
};
