import { gzipSync } from 'node:zlib'

// Pi extension for an ordinary owner DM or its work channel. The session flag selects presentation,
// never authority. The existing MCP tools still resolve the live turn and grants.
export function isChatBinding(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(value)
}

const index = { type: 'integer', minimum: 0 }
const more = { type: 'boolean', description: 'True only if you still have work in this chat turn.' }

export default function chat(pi) {
  const channelId = process.env.NGERTIIN_BOT_DM
  const worker = process.env.NGERTIIN_BOT_WORK
  const work = isChatBinding(worker) && worker === process.env.NGERTIIN_SESSION_ID
  if (!work && !isChatBinding(channelId)) return

  // Pi's JSON request hook runs before the SDK applies authentication.
  // Only our own proxy advertises this wire format. Keep stream and model
  // available to the SDK, and leave the original provider request intact.
  pi.on('before_provider_request', ({ payload }, { model }) => {
    const proxy = process.env.NGERTIIN_LLM_PROXY_URL
    if (
      process.env.NGERTIIN_LLM_PROXY_ENCODING !== 'gzip-json-v1' ||
      !proxy?.endsWith('/internal/llm-proxy/custom-openai') ||
      model?.provider !== 'custom-openai' ||
      model.baseUrl !== proxy ||
      payload?.stream !== true ||
      payload.model !== model.id ||
      !Array.isArray(payload.messages)
    )
      return

    const body = JSON.stringify(payload)
    if (body.length < 12_000 || body.length > 524_288 || Buffer.byteLength(body) > 524_288) return
    const ngertiinGzip = gzipSync(body, { level: 5 }).toString('base64')
    if (ngertiinGzip.length < body.length * 0.8)
      return { ngertiinGzip, model: model.id, stream: true }
  })

  if (work) {
    // The Task still generates its own visible answer after reporting. Never
    // terminate a worker based on a private handoff or expose it to a DM.
    pi.registerTool({
      name: 'report_task',
      label: 'Report result',
      reachesTools: () => ['mcp__ngertiin_tools__report_task'],
      description:
        'Return verified evidence, a useful result or blocker to the parent. Use a fresh report_id per revision and reuse it unchanged on retry. Only user-facing findings and accessible outputs. Skip routine progress. Ready means pending review. Done requires verification.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          report_id: { type: 'string', minLength: 1, maxLength: 128 },
          status: {
            type: 'string',
            enum: ['working', 'waiting', 'ready', 'blocked', 'failed', 'done'],
          },
          summary: { type: 'string', minLength: 1, maxLength: 3000 },
        },
        required: ['report_id', 'status', 'summary'],
      },
      async execute(_id, args, signal, _update, ctx) {
        const { result, isError } = await ctx.executeTool(
          'mcp__ngertiin_tools__report_task',
          { ...args, label: 'Report result' },
          { signal },
        )
        return { ...result, isError, terminate: false }
      },
    })
    return
  }

  const handled = new Set()
  pi.on('agent_start', () => handled.clear())

  // Only confirmed delivery of the last outstanding answer releases the turn.
  // Pi itself handles mixed batches and steering queued during the tool call.
  async function deliver(ctx, tool, args, signal, pending) {
    const { result, isError } = await ctx.executeTool(
      `mcp__ngertiin_tools__${tool}`,
      { ...args, label: tool === 'channel_post' ? 'Reply' : 'Start work' },
      { signal },
    )
    if (isError) return { ...result, isError: true, terminate: false }

    const receipt = result.structuredContent?.structuredContent
    const posts = receipt?.dmPostIndices
    const posted = tool === 'channel_post'
    const confirmed =
      receipt?.channelId === channelId &&
      typeof receipt.messageId === 'string' &&
      receipt.messageId.length > 0 &&
      (posted
        ? receipt.posted === true
        : receipt.threadId && ['queued', 'started'].includes(receipt.status))

    if (!confirmed || !Array.isArray(posts)) return { ...result, terminate: false }
    const target = posted
      ? (args.replyTo ?? (posts.length === 1 ? posts[0] : undefined))
      : args.originPostIndex
    if (!pending && posts.includes(target)) handled.add(target)

    return {
      ...result,
      terminate: !pending && (posted || posts.length > 0) && posts.every((id) => handled.has(id)),
    }
  }

  pi.registerTool({
    name: 'channel_post',
    label: 'Reply',
    reachesTools: () => ['mcp__ngertiin_tools__channel_post'],
    description:
      'Send the public answer to the active DM, including verified Task results. Routing is automatic. Use replyTo for a specific post. Keep private work and commands out.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 20000 },
        replyTo: index,
        files: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 10,
          description: 'Uploaded file group IDs.',
        },
        more,
      },
      required: ['text'],
    },
    execute(_id, { text, replyTo, files, more }, signal, _update, ctx) {
      return deliver(
        ctx,
        'channel_post',
        { channelId, text, replyTo, ...(files && { files }) },
        signal,
        more,
      )
    },
  })

  pi.registerTool({
    name: 'create_thread',
    label: 'Start work',
    reachesTools: () => ['mcp__ngertiin_tools__create_thread'],
    description:
      'Start new non-Code background work on this runtime. The requestId and delivery instructions are automatic. Include the owner post index, a short public title and one short public acknowledgement in the requester’s language. Supply a concise private brief only for a subset, context-dependent request, attachments or sensitive content. Never include secrets or delivery instructions. The chat shows your acknowledgement on acceptance. Do not repeat it. For multiple outcomes number each part starting at 1 and give each a brief.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        originPostIndex: index,
        title: { type: 'string', minLength: 1, maxLength: 160 },
        acknowledgement: { type: 'string', minLength: 1, maxLength: 240 },
        brief: { type: 'string', minLength: 1, maxLength: 2900 },
        part: { type: 'integer', minimum: 1 },
        more,
      },
      required: ['originPostIndex', 'title'],
    },
    execute(_id, { originPostIndex: index, title, acknowledgement, brief, part, more }, signal, _update, ctx) {
      if (part !== undefined && !brief?.trim())
        throw new Error('Supply a brief for each separate outcome.')
      return deliver(
        ctx,
        'create_thread',
        {
          title,
          ...(acknowledgement && { acknowledgement }),
          originPostIndex: index,
          requestId: `dm-${channelId}-${index}-${part ?? 1}`,
          ...(!brief && { useOwnerPost: true }),
          prompt: [
            brief,
            'Do this work here. Verify it and use only report_task for delivery to the parent.',
          ]
            .filter(Boolean)
            .join('\n'),
        },
        signal,
        more,
      )
    },
  })

  pi.on('before_agent_start', ({ systemPrompt }) => ({
    systemPrompt:
      systemPrompt +
      '\nIn this DM call channel_post directly for answers. For one self-contained text request for new background work call create_thread with originPostIndex, title and acknowledgement. Routing, stable request IDs and reporting instructions are automatic. Use tool_search for the full MCP tools for Code, status, revisions or other work. The chat displays the acknowledgement when accepted.',
  }))
}
