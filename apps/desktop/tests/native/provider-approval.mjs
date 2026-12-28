import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Drive the native one-time decision, never a persistent rule. The Pi test
// extension is opt-in on a disposable profile, as is OpenCode's ask mode.
// Nothing from a viewer, message, CLI or server is used as a command.
const name = "approval.txt";
const sample = "synthetic";
export function installPiQuestion(launch, context) {
  const hash = createHash("sha256").update(context.NGERTIIN_SESSION_ID).digest("hex");
  const directory = join(
    launch.agentHome,
    ".ngertiin",
    "session-homes",
    hash,
    ".pi",
    "agent",
    "extensions",
  );
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, "fixture.ts"),
    `
   export default function extension(pi) {
     pi.on("tool_call",async(event,ctx)=>{
       if(event.toolName==="write" && !(await ctx.ui.confirm("Test","Write the sample?")))
          return {block:true,reason:"Denied"}
     })
   }`,
    { flag: "wx" },
  );
}

export function requestedAction(launch, turn, data) {
  const tools = data.tools ?? [];
  let museShell;
  if (launch.provider === "muse-code") {
    const available = tools.find((t) => t.name === "muse")?.tools ?? [];
    // Muse advertises its per-platform command tool inside the namespace.
    // A Windows command must run as PowerShell even if the tool keeps its
    // cross-platform name. Never inject a user command or executable here.
    const names = process.platform === "win32" ? ["powershell", "bash", "shell"] : ["bash"];
    museShell = names.find((name) => available.some((t) => t.name === name));
    // Model the route to human review explicitly. The fixture reviewer
    // cannot approve any operation.
    if (available.some((t) => t.name === "submit_approval_assessment"))
      return [
        "submit_approval_assessment",
        {
          risk_level: "medium",
          user_authorization: "unknown",
          outcome: "escalate",
          rationale: "The sample file needs a human decision.",
        },
      ];
    if (available.some((t) => t.name === "submit_reminder_decision"))
      return [
        "submit_reminder_decision",
        { decision: "none", next_step: null, reason: "Test finished." },
      ];
  }
  if (
    !turn ||
    !["allow", "deny"].includes(turn.kind) ||
    turn.issued ||
    !tools.length ||
    !data.stream
  )
    return;
  const workspace = launch.workspace;
  const path = join(workspace, name);
  const command = "echo synthetic > approval.txt";
  const description = "Write the disposable sample";
  const sandbox_permissions = "require_escalated";
  const actions = {
    "claude-code": ["Write", { file_path: path, content: sample }],
    codex: [
      "exec_command",
      { cmd: command, workdir: workspace, sandbox_permissions, justification: description },
    ],
    "muse-code": [
      museShell,
      {
        // Exercise the native Windows terminal even when the adapter itself
        // is connected only to anonymous pipes in a GUI application.
        ...(process.platform === "win32"
          ? {
              command: "Set-Content -LiteralPath approval.txt -Value synthetic -Encoding Ascii",
              tty: true,
              yield_time_ms: 30000,
            }
          : { command, workdir: workspace, login: false }),
        description,
        sandbox_permissions,
      },
    ],
    pi: ["write", { path, content: sample }],
    // Resolve relative to the ACP session cwd on every OS. A short or
    // aliased absolute temp path otherwise requests external-folder access.
    opencode: ["write", { filePath: name, content: sample }],
  };
  if (!actions[launch.provider]?.[0]) throw Error("The native command tool is not available.");
  turn.issued = true;
  return actions[launch.provider];
}

export function verifyDecision(workspace, allowed) {
  const file = join(workspace, name);
  if (existsSync(file) !== allowed) throw Error();
  if (allowed) {
    const bytes = readFileSync(file);
    if (!["utf8", "utf16le"].some((encoding) => bytes.toString(encoding).trim() === sample))
      throw Error();
  }
}
