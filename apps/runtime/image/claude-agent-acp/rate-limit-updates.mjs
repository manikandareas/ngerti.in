// Forward Claude Agent SDK `rate_limit_event` notifications to Ngertiin over ACP
// unconditionally (even before the first assistant message reports token totals) so
// the server can refresh its in-memory subscription quota cache without spawning
// an extra cold CLI probe.
function replaceOnce(source, anchor, replacement, what) {
  if (source.split(anchor).length !== 2) throw new Error(`Expected one Claude ${what}.`)
  return source.replace(anchor, () => replacement)
}

export function patchClaudeRateLimitUpdates(source) {
  const anchor = `                    case "rate_limit_event": {
                        if (lastAssistantTotalUsage !== null) {
                            await sendUpdate({
                                sessionId: message.session_id,
                                update: {
                                    sessionUpdate: "usage_update",
                                    used: lastAssistantTotalUsage,
                                    size: session.contextWindowSize,
                                    _meta: { "_claude/rateLimit": message.rate_limit_info },
                                },
                            });
                        }
                        break;
                    }`

  return replaceOnce(
    source,
    anchor,
    `                    case "rate_limit_event": {
                        if (message.rate_limit_info && typeof message.rate_limit_info === "object") {
                            void this.client.sessionUpdate({
                                sessionId: params.sessionId,
                                update: {
                                    sessionUpdate: "session_info_update",
                                    _meta: { "ai.ngertiin/rateLimit": message.rate_limit_info },
                                },
                            }).catch((error) => this.logger.error("Could not publish rate limit update", error));
                        }
                        if (lastAssistantTotalUsage !== null) {
                            await sendUpdate({
                                sessionId: message.session_id,
                                update: {
                                    sessionUpdate: "usage_update",
                                    used: lastAssistantTotalUsage,
                                    size: session.contextWindowSize,
                                    _meta: { "_claude/rateLimit": message.rate_limit_info },
                                },
                            });
                        }
                        break;
                    }`,
    'rate-limit event handoff',
  )
}
