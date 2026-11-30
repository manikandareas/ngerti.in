export const WORKSPACE_RENDERER_MARKER = 'name="ngertiin-workspace-renderer" content="ngertiin"';

export function isWorkspaceRenderer(html: string) {
  return html.includes(WORKSPACE_RENDERER_MARKER);
}

/** The marker lives in the HTML head; do not buffer an unrelated renderer response. */
export async function verifyRendererResponse(response: Response, origin: string) {
  const reader = response.body?.getReader();
  if (!response.ok || !reader) {
    await reader?.cancel();
    throw new Error(`The workspace renderer is unavailable at ${origin}.`);
  }
  const decoder = new TextDecoder();
  let prefix = "";
  let remaining = 16 * 1024;
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, remaining);
      prefix += decoder.decode(chunk, { stream: true });
      remaining -= chunk.length;
      if (isWorkspaceRenderer(prefix)) return;
    }
    throw new Error(`The renderer at ${origin} is not the adopted Ngertiin workspace.`);
  } finally {
    await reader.cancel().catch(() => {});
  }
}
