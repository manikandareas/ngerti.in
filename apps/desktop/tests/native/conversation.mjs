// Use the same streaming API, approval response and stop controls as the
// composer. Only fixed test outcomes leave the installed webview.
window.testConversation = async (teamId, runtimeId, scenario, previous) => {
  const api = window.api;
  const id = () => crypto.randomUUID();
  const binding = { agentRuntime: "opencode", runtimeId };
  let stage = "create";
  const sessions = new Map();
  const release = api.onAgentEvent(({ streamId, event }) => {
    const turn = sessions.get(streamId);
    if (!turn) return;
    if (event.type === "end") turn.ended = true;
    if (event.type === "error") turn.failed = true;
    if (event.type === "queued") turn.queued = true;
    if (event.type !== "sse") return;
    const frame = event.data;
    if (frame.type === "tool-approval-request") turn.approval = frame;
    if (frame.type === "text-delta") turn.deltas.push(frame.delta ?? frame.textDelta);
  });
  const start = (sessionId, input, extra = {}) => {
    const streamId = extra.streamId ?? id();
    const turn = { streamId, deltas: [] };
    sessions.set(streamId, turn);
    const messages =
      typeof input === "string"
        ? [{ role: "user", id: id(), parts: [{ type: "text", text: input }] }]
        : input;
    turn.userId = messages.find((message) => message.role === "user")?.id;
    turn.done = api.agentStart({ streamId, sessionId, teamId, ...binding, messages, ...extra });
    return turn;
  };
  const wait = async (name, check) => {
    stage = name;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const result = await check();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw Error();
  };
  const get = (sid) => api.agentGetConversation(sid, teamId);
  // A 202 queue admission ends its HTTP stream. Follow the active run on
  // the same conversation just as the panel does. Never resubmit the prompt.
  const held = async (sid, prompt, name, ready) => {
    let turn = start(sid, prompt);
    let following = false;
    return wait(name, async () => {
      if (turn.queued && !following) {
        stage = "queued turn admission";
        const { activeRun } = await get(sid);
        // A preceding run can still own the session. Its stream must
        // never receive this turn's decision or cancellation.
        if (activeRun?.streamId !== turn.streamId) return false;
        await turn.done;
        stage = "queued stream reattachment";
        following = true;
        turn = start(sid, [], { streamId: activeRun.streamId, resume: true, resumeFrom: 0 });
      }
      if (ready(turn)) return turn;
      if (turn.failed || turn.ended) {
        stage = turn.failed ? "held stream error" : "premature stream end";
        throw Error();
      }
      return false;
    });
  };
  const text = (message) => message.parts.map((p) => p.text ?? "").join("");
  const settled = (sid, result, userId) =>
    wait("saved response", async () => {
      const chat = await get(sid);
      const last = chat.messages.at(-1);
      if (chat.activeRun) stage = "waiting for run";
      else if (chat.runtimeId !== runtimeId) stage = "runtime selection";
      else if (last?.role !== "assistant") stage = "missing assistant";
      else if (userId && chat.messages.findLast((m) => m.role === "user")?.id !== userId)
        stage = "waiting for the submitted message";
      else if (!text(last).includes(result)) stage = "response content";
      else return chat;
      return false;
    });
  const reply = async (sid, turn, expected) => {
    await turn.done;
    stage = "stream termination";
    if (!turn.userId || !turn.ended || turn.failed) throw Error();
    // A queued request returns 202 without deltas, including while a stopped
    // runtime is releasing its session. Match the actual user message before
    // accepting a saved reply, even if two turns have identical output.
    stage = "streamed text";
    if (!turn.queued && turn.deltas.join("") !== expected) throw Error();
    await settled(sid, expected, turn.userId);
  };
  const bot = async (title) => (await api.agentCreateBot(teamId, { title, ...binding })).sessionId;
  try {
    if (scenario === "group" || scenario === "dm") {
      const group = scenario === "group";
      const other = group ? await bot("Mira") : undefined;
      const { sessionId } = await api.agentCreateChannel(teamId, group);
      stage = "add members";
      if (other) await api.agentAddChannelAgent(sessionId, teamId, other);
      await api.agentAddChannelAgent(sessionId, teamId, previous);
      stage = group ? "mention" : "private message";
      const input = id();
      await api.agentPostChannelMessage(
        sessionId,
        teamId,
        group ? `@Dara desktop-test-group-${sessionId}` : `desktop-test-direct-${sessionId}`,
        input,
      );
      await wait(group ? "group reply" : "private reply", async () => {
        const records = (await get(sessionId)).messages;
        const ask = records.find((m) => m.id === input);
        const replies = records.filter((m) =>
          text(m).includes(group ? "Installed fixture completed." : "Installed private reply."),
        );
        return (
          ask &&
          (!group || ask.metadata?.replyAgentId === previous) &&
          replies.length === 1 &&
          replies[0].metadata?.sender?.id === previous
        );
      });
      if (!other) return { ok: true, chatId: sessionId };
      stage = "silent group member";
      const silent = await get(other);
      if (silent.activeRun || silent.messages.length) throw Error();
      return { ok: true };
    }
    const sid = previous ?? (await bot("Dara"));
    if (scenario === "stream" || scenario === "restart") {
      const again = scenario === "restart";
      stage = "direct stream";
      const turn = start(sid, again ? "desktop-test-resume" : "desktop-test-normal");
      await reply(sid, turn, again ? "Installed fixture resumed." : "Installed fixture completed.");
      return { ok: true, sid };
    }
    if (scenario === "tracking") {
      stage = "track a durable review";
      const turn = start(sid, "Track this review until I respond. desktop-test-goal");
      await turn.done;
      await settled(sid, "Installed fixture tracked.", turn.userId);
      const headers = { "x-ngertiin-client": "workspace", "content-type": "application/json" };
      const path = `/_workspace/agent/conversations/${encodeURIComponent(sid)}/goals`;
      const query = `?teamId=${encodeURIComponent(teamId)}`;
      stage = "recorded Goal";
      const { goals, canManage } = await (await fetch(path + query, { headers })).json();
      const goal = goals.find((g) => g.title === "Track the installed review");
      if (!canManage || goal?.state !== "active") throw Error();
      const control = (state, revision) =>
        fetch(`${path}/${goal.id}${query}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ state, expected_revision: revision }),
        });
      stage = "pause Goal";
      const paused = await (await control("paused", goal.revision)).json();
      if (paused.state !== "paused" || paused.revision <= goal.revision) throw Error();
      stage = "stale Goal action";
      if ((await control("stopped", goal.revision)).status !== 409) throw Error();
      stage = "check-in schedule";
      const routine = (await api.agentListTriggers(teamId, sid)).find(
        (t) => t.enabled && t.targetSessionId === sid && t.triggerType === "heartbeat",
      );
      if (!routine) throw Error();
      for (const enabled of [false, true]) {
        stage = enabled ? "resume Routine" : "pause Routine";
        await api.agentUpdateTrigger(routine.id, { enabled }, teamId);
        const saved = await api.agentGetTrigger(routine.id, teamId);
        if (saved.enabled !== enabled || (enabled && !saved.nextRunAt)) throw Error();
      }
      return { ok: true };
    }
    if (scenario === "attachment") {
      stage = "paste";
      const sample = "Attached from the composer · 日本.";
      const name = "Sample 雪.txt";
      const filePaths = await api.savePastedAttachments({
        files: [{ name, type: "text/plain", bytes: new TextEncoder().encode(sample) }],
      });
      stage = "upload and finalize";
      const group = await api.fileTransferUpload({ teamId, filePaths });
      if (group.status !== "ready" || group.files[0].fileName !== name) throw Error();
      stage = "preview";
      const scope = { teamId, groupId: group.groupId, fileId: group.files[0].id };
      const { text } = await api.fileTransferReadText(scope);
      if (text !== sample) throw Error();
      const data = {
        type: "transfer-upload",
        groupId: group.groupId,
        status: "ready",
        files: group.files.map(({ fileName, size, status }) => ({ fileName, size, status })),
      };
      stage = "attachment";
      const sent = start(sid, [
        {
          id: id(),
          role: "user",
          parts: [
            { type: "text", text: "desktop-test-file" },
            { type: "data-attachment", data },
          ],
        },
      ]);
      await reply(sid, sent, "Installed fixture verified attachment.");
      return { ok: true };
    }
    if (scenario === "stop") {
      const pending = await held(sid, "desktop-test-pause", "active turn", (turn) =>
        turn.deltas.join("").includes("waiting for stop."),
      );
      stage = "partial answer before completion";
      if (pending.ended || pending.failed) throw Error();
      const next = start(sid, "desktop-test-normal");
      await wait("queue admission", () => next.queued);
      const messages = await wait("queue", async () => {
        const queue = await api.agentListQueue(sid, teamId);
        return queue.messages.length === 1 && queue.messages;
      });
      stage = "withdraw";
      await api.agentUnqueueMessage(sid, messages[0].id, teamId);
      if ((await api.agentListQueue(sid, teamId)).messages.length) throw Error();
      stage = "cancel";
      const result = await api.agentAbort(pending.streamId);
      if (!["local", "forwarded"].includes(result.status)) throw Error();
      await wait("stop", async () => pending.ended && !(await get(sid)).activeRun);
      stage = "new message after stop";
      const turn = start(sid, "desktop-test-normal");
      await reply(sid, turn, "Installed fixture completed.");
      return { ok: true };
    }
    if (scenario === "allow" || scenario === "deny") {
      const approved = scenario === "allow";
      stage = "require approval";
      if ((await api.agentSetAutoModeBypass(sid, false)).bypass) throw Error();
      const waiting = await held(
        sid,
        "desktop-test-permission",
        "approval prompt",
        (turn) => turn.approval,
      );
      const { approvalId, toolCallId } = waiting.approval;
      stage = "human decision";
      const turn = start(
        sid,
        [
          {
            id: id(),
            role: "assistant",
            parts: [
              {
                type: "dynamic-tool",
                toolName: "Read",
                state: "approval-responded",
                input: { path: "fixture.txt" },
                toolCallId,
                approval: { id: approvalId, approved },
              },
            ],
          },
        ],
        { resumeReason: "approval-decision", continueAfterInterruption: true },
      );
      await turn.done;
      await settled(sid, approved ? "Action allowed." : "Action denied.");
      return { ok: true };
    }
    throw Error();
  } catch {
    return { ok: false, stage };
  } finally {
    release();
  }
};
