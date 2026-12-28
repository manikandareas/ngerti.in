// Fixed model frames only. No recorded responses, user traffic or external API calls.
import { randomUUID } from "node:crypto";
export function reply({ p, req, res, data, model, provider, action }) {
  const json = (value) =>
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
  if (req.method === "GET") {
    const ms = {
      id: model,
      model_id: model,
      name: model,
      display_name: model,
      provider: "meta",
      provider_id: "meta",
      default: true,
      context_length: 64000,
    };
    json({ data: [ms], models: [ms] });
    return;
  }
  const callId = `call_${randomUUID()}`;
  const args = JSON.stringify(action?.[1]);
  const text = "offline-verified";
  const start = () =>
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  const emit = (type, body) =>
    res.write(
      `${type ? `event: ${type}\n` : ""}data: ${JSON.stringify(type ? { type, ...body } : body)}\n\n`,
    );
  const done = () => res.end("data: [DONE]\n\n");
  if (/\/messages$/.test(p)) {
    const message = {
      id: `msg_${randomUUID()}`,
      type: "message",
      role: "assistant",
      content: [],
      model,
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    if (!data.stream) {
      json({ ...message, content: [{ type: "text", text }], stop_reason: "end_turn" });
      return;
    }
    start();
    emit("message_start", { message });
    if (action) {
      emit("content_block_start", {
        index: 0,
        content_block: { type: "tool_use", id: callId, name: action[0], input: {} },
      });
      emit("content_block_delta", {
        index: 0,
        delta: { type: "input_json_delta", partial_json: args },
      });
      emit("content_block_stop", { index: 0 });
      emit("message_delta", {
        delta: { stop_reason: "tool_use", stop_sequence: null },
        usage: { output_tokens: 2 },
      });
      emit("message_stop", {});
      res.end();
      return;
    }
    emit("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    emit("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
    emit("content_block_stop", { index: 0 });
    emit("message_delta", {
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 2 },
    });
    emit("message_stop", {});
    res.end();
  } else if (p.endsWith("/responses")) {
    const time = Math.floor(Date.now() / 1e3);
    const content = { type: "output_text", text, annotations: [] };
    const msg = {
      id: `msg_${randomUUID()}`,
      type: "message",
      role: "assistant",
      status: "in_progress",
      content: [],
    };
    const record = {
      id: `resp_${randomUUID()}`,
      object: "response",
      status: "in_progress",
      created_at: time,
      output: [],
      model,
      error: null,
    };
    const item = { ...msg, status: "completed", content: [content] };
    const ended = {
      ...record,
      status: "completed",
      output: [item],
      usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
    };
    if (!data.stream) {
      json(ended);
      return;
    }
    start();
    const index = { output_index: 0, item_id: msg.id, content_index: 0 };
    let n = 0;
    const event = (e, values) => emit(`response.${e}`, { sequence_number: n++, ...values });
    event("created", { response: record });
    event("in_progress", { response: record });
    if (action) {
      const tool = {
        type: "function_call",
        name: action[0],
        id: `fc_${randomUUID()}`,
        call_id: callId,
        status: "in_progress",
        arguments: "",
        ...(provider === "muse-code" ? { namespace: "muse" } : {}),
      };
      const complete = { ...tool, status: "completed", arguments: args };
      event("output_item.added", { output_index: 0, item: tool });
      event("function_call_arguments.delta", { output_index: 0, item_id: tool.id, delta: args });
      event("function_call_arguments.done", { output_index: 0, item_id: tool.id, arguments: args });
      event("output_item.done", { output_index: 0, item: complete });
      event("completed", { response: { ...ended, output: [complete] } });
      res.end();
      return callId;
    }
    event("output_item.added", { output_index: 0, item: msg });
    event("content_part.added", { ...index, part: { ...content, text: "" } });
    event("output_text.delta", { ...index, delta: text });
    event("output_text.done", { ...index, text });
    event("content_part.done", { ...index, part: content });
    event("output_item.done", { output_index: 0, item });
    event("completed", { response: ended });
    res.end();
  } else if (p.endsWith("/chat/completions")) {
    const row = {
      id: `chatcmpl-${randomUUID()}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
    };
    const message = { role: "assistant", content: text };
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (!data.stream) {
      json({
        ...row,
        object: "chat.completion",
        usage,
        choices: [{ index: 0, message, finish_reason: "stop" }],
      });
      return;
    }
    start();
    if (action) {
      const tool = {
        id: callId,
        index: 0,
        type: "function",
        function: { name: action[0], arguments: args },
      };
      emit(null, {
        ...row,
        choices: [
          { index: 0, delta: { role: "assistant", tool_calls: [tool] }, finish_reason: null },
        ],
      });
      emit(null, {
        ...row,
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
        usage,
      });
      done();
      return;
    }
    emit(null, { ...row, choices: [{ index: 0, delta: message, finish_reason: null }] });
    emit(null, { ...row, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage });
    done();
  } else {
    res
      .writeHead(400, { "content-type": "application/json" })
      .end(JSON.stringify({ error: { message: "Offline stub" } }));
  }
}
