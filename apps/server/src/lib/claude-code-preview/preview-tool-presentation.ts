// AI-SDK-adapted MCP tools delegate their card to the runtime's ACP call id.
// This is an ownership contract, not a match between concurrent invocations.
export const TOOL_PRESENTATION = 'ai.ngertiin/toolPresentation'
export const TOOL_PRESENTATION_FRAME = 'ngertiin-tool-presentation'

export function runtimeToolResult(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null
  const outer = value as Record<string, unknown>
  const result = outer.result && typeof outer.result === 'object' ? outer.result : outer
  const record = result as Record<string, unknown>
  const meta = record._meta as Record<string, unknown> | undefined

  return meta?.[TOOL_PRESENTATION] === 'runtime' ? record : null
}

/** Why a call failed: plain text, or Codex's `{ result, error }` around an MCP result. */
export function runtimeToolFailure(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return
  const { result, error } = value as { result?: unknown; error?: { message?: unknown } | null }

  if (typeof error?.message === 'string') return error.message
  if (!result || typeof result !== 'object') return
  const output = runtimeToolOutput(result as Record<string, unknown>)

  return (typeof output === 'string' ? output : JSON.stringify(output)) || undefined
}

export function runtimeToolOutput(result: Record<string, unknown>): unknown {
  // Codex sends null here when the tool returned only text.
  if (result.structuredContent != null) return result.structuredContent
  const content: unknown[] = Array.isArray(result.content) ? result.content : []
  const text = content
    .flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const part = item as Record<string, unknown>

      return part.type === 'text' && typeof part.text === 'string' ? [part.text] : []
    })
    .join('\n')

  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}
