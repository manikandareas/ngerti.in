// The `ngertiin-tools` MCP surface: host-control tools that cannot be expressed
// as ordinary domain REST resources (memory, decisions, local Desktop actions,
// channel delivery, …), served to the Claude Code runtime per conversation.
import { createHash } from 'node:crypto'

import { resolvePreviewToolContext } from './preview-tool-context-resolve'
import { previewToolModules } from './preview-tools'

import type { PreviewToolContext, PreviewToolModule } from './preview-tool-context'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'

export { toolModuleFromAiSdkTools } from './preview-tools/ai-sdk-adapter'

export const NGERTIIN_TOOLS_INSTRUCTIONS =
  "Ngertiin's native tools for this conversation: memory (save_memory / " +
  'memory_get), charts, artifacts, team-skill authoring, decisions, local Desktop actions, ' +
  'computers from Ngertiin on team instabox accounts (list_boxes / create_box / update_box), Ngertiin sub-agents (lookup_work / create_thread / send_message_to_thread / update_thread / list_agent_runtimes / set_thread_parent / archive_thread / stop_thread), Ngertiin channels (channel_read / channel_post / channel_create), and channel delivery. ' +
  'When the user asks for a sub-agent (in any language), use create_thread, not your ' +
  "runtime's built-in subagent tool, unless they explicitly ask for the built-in one. " +
  'Treat Project and Task mentions as references. Use lookup_work for status or resolving targets, ask for ambiguous or missing Projects, use a stable requestId for each dispatch, and preserve an existing Task with send_message_to_thread. Never select a checkout from prose. ' +
  'List yours with list_recent_conversations children:true. ' +
  'When progress needs an answer only the user can provide, use request_user_decision ' +
  'with the question as one short line, its context in `body`, and optional choices; its answer ' +
  'arrives as a new message. ' +
  'This registers the question in Needs your input; a question written only in chat does not. ' +
  'Use capture_goal when the user entrusts a durable outcome that needs tracking beyond the current turn. ' +
  'Capture it without asking an extra permission question. Read list_goals first to reuse the right identity for corrections. ' +
  'An immediate request, a multi-step task, or a standalone Routine does not by itself need a Goal. ' +
  'For a tracked Goal, call report_goal as you finish. Choose a continuation only when another turn can make progress. ' +
  'Use wait or blocked when an answer, resource or decision is needed. Report file evidence when a successful Goal turn advances the work; list_goals shows retained verified evidence. Completion rechecks the verified published results, including results from earlier successful Goal turns. ' +
  'When the user asks for an artifact, a document, or to see HTML, an SVG or a full file ' +
  'rendered, show it with render_artifact; it opens beside the chat. ' +
  'Connected apps use the selected Composio or MCP connection; product tools use the ' +
  'canonical Ngertiin REST API. Every call renders its own card in the Ngertiin chat UI — ' +
  'do not re-describe the output in prose beyond what the user needs. Every ' +
  "tool takes a `label`: a 5-12 word summary of this call in the user's " +
  'language, shown as the step title. For save_memory, always pass `scope` ' +
  'explicitly: use `team` for shared infrastructure state or changes, ' +
  'operational decisions, and reusable findings; use `personal` only for ' +
  'user-specific preferences or context.'

export function ngertiinToolsSurface(modules: readonly PreviewToolModule[]): McpSurface {
  return {
    serverName: 'ngertiin-tools',
    instructions: NGERTIIN_TOOLS_INSTRUCTIONS,
    toolDefinitions: modules.flatMap((module) => [...module.definitions]),
  }
}

export function mergeToolHandlers(
  modules: readonly PreviewToolModule[],
  ctx: PreviewToolContext,
): Record<string, ToolHandler> {
  const merged: Record<string, ToolHandler> = {}

  for (const module of modules) {
    for (const [name, handler] of Object.entries(module.handlers(ctx))) {
      if (name in merged) throw new Error(`Duplicate preview tool name: ${name}`)
      merged[name] = handler
    }
  }

  return merged
}

/** Surface + handlers for one conversation's `ngertiin-tools` MCP request. */
export async function ngertiinToolsMcp(
  ctx: PreviewToolContext,
): Promise<{ surface: McpSurface; tools: Record<string, ToolHandler> }> {
  const modules = await previewToolModules(ctx)

  return { surface: ngertiinToolsSurface(modules), tools: mergeToolHandlers(modules, ctx) }
}

/**
 * A short hash of the tools' names and input schemas: a new parameter on an
 * existing tool counts too. Descriptions are left out, as they embed per-turn
 * data (the date, the selected credentials) that would respawn every turn.
 */
export function toolsHash(definitions: readonly unknown[]): string {
  const tools = definitions.map((definition) => {
    const { name, inputSchema } = definition as { name: string; inputSchema?: unknown }

    return JSON.stringify([name, inputSchema ?? null])
  })

  return createHash('sha256').update(tools.join('\n')).digest('hex').slice(0, 12)
}

/**
 * The conversation's `toolsHash`, declared in the `ngertiin-tools` URL. Agents
 * read the tool list only when they start, so the runtime respawns an idle
 * agent, resuming its conversation, when this changes.
 */
export async function ngertiinToolsVersion(
  args: Parameters<typeof resolvePreviewToolContext>[0],
): Promise<string | undefined> {
  try {
    const modules = await previewToolModules(await resolvePreviewToolContext(args))

    return toolsHash(ngertiinToolsSurface(modules).toolDefinitions)
  } catch {
    return undefined
  }
}
