import { z } from 'zod'

export const LOCAL_AGENT_PROVIDERS = [
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'dsh',
  'hermes',
  'pi',
  'muse-code',
] as const

export type LocalAgentProvider = (typeof LOCAL_AGENT_PROVIDERS)[number]

const controlChoicesSchema = z
  .array(
    z.object({
      value: z.string().min(1).max(100),
      name: z.string().max(200),
      // Claude names the level its "default" stands for here.
      description: z.string().max(200).optional(),
    }),
  )
  .max(100)

/** Off and each speed the agent offers (Fast, Ultrafast). Older probes sent on/off as a boolean. */
export const fastChoicesSchema = z.union([
  z.boolean().transform((on) =>
    on
      ? [
          { value: 'on', name: 'On' },
          { value: 'off', name: 'Off' },
        ]
      : [],
  ),
  controlChoicesSchema,
])

const modelControlsSchema = z.object({
  effort: controlChoicesSchema,
  fast: fastChoicesSchema,
  defaultFast: z.string().max(100).optional(),
  defaultEffort: z.string().max(100).optional(),
})

/** What the computer's agent advertises before any conversation. */
export const localModelCatalogSchema = z.object({
  models: z
    .array(
      z.object({
        id: z.string().min(1).max(500),
        name: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
      }),
    )
    .max(200),
  // Empty on a controls-only report, which names no model to default to.
  defaultModel: z.string().max(500),
  controls: z.record(z.string().max(500), modelControlsSchema),
  /** The runtime offered settings but no model list; its controls sit under `default`. */
  controlsOnly: z.literal(true).optional(),
})

/** One usage window as Anthropic or ChatGPT reports it. A window that does not
 *  fit becomes null rather than failing: the good windows beside it still count. */
const usageWindowSchema = z
  .object({
    utilization: z.number().optional(),
    resets_at: z.string().max(60).nullable().optional(),
    used_percent: z.number().optional(),
    limit_window_seconds: z.number().optional(),
    reset_after_seconds: z.number().optional(),
  })
  .nullable()
  .catch(null)

const localUsageSchema = z.object({
  five_hour: usageWindowSchema.optional(),
  seven_day: usageWindowSchema.optional(),
  seven_day_opus: usageWindowSchema.optional(),
  seven_day_sonnet: usageWindowSchema.optional(),
  plan_type: z.string().max(60).optional(),
  rate_limit: z
    .object({
      primary_window: usageWindowSchema.optional(),
      secondary_window: usageWindowSchema.optional(),
    })
    .nullable()
    .optional(),
})

/** One agent the computer is running right now; absent from `agents` when it is not. */
export const localAgentStatusSchema = z.object({
  cli: z.object({
    installed: z.boolean(),
    loggedIn: z.boolean().nullable(),
    proxyModels: z.array(z.string().max(210).regex(/^(openai|anthropic)\/[a-zA-Z0-9._:-]+$/u))
      .max(200).optional().catch(undefined),
    /** Signed in with an API key rather than an account; never the key itself. */
    apiKey: z.boolean().optional().catch(undefined),
    /** A configured model provider takes precedence over the CLI account. */
    customProvider: z.boolean().optional().catch(undefined),
    credentialExpiresAt: z.string().max(40).datetime().optional().catch(undefined),
    /** An added agent's CLI being installed by the computer, or why that failed. */
    installing: z.boolean().optional().catch(undefined),
    installError: z.string().max(500).optional().catch(undefined),
  }),
  version: z.string().max(200).optional(),
  // Never fatal, like usage: a catalog over its bounds costs the model picker,
  // not the computer's presence.
  models: localModelCatalogSchema.optional().catch(undefined),
  /** The provider's own usage body, as the computer read it with its own
   *  credential, narrowed to the fields runtime-quota normalizes. Unknown keys
   *  are stripped rather than rejected: a provider may add a window, and this
   *  must not be a way to relay anything else to the rest of the team. */
  // Never fatal: usage is decoration, and a reading that does not fit must not
  // cost the computer its whole heartbeat.
  usage: localUsageSchema.optional().catch(undefined),
  /** When that computer read it. Codex reports its windows as offsets from the
   *  moment it was asked, so normalizing against anything else drifts. */
  usageAt: z.string().max(40).optional().catch(undefined),
  /** The account whose quota it spends, as a hash only that computer can make. */
  accountKey: z.optional(z.string().regex(/^[0-9a-f]{16}$/u)).catch(undefined),
})

export type LocalAgentStatus = z.infer<typeof localAgentStatusSchema>

export const agentInstanceSchema = z.object({
  instanceId: z.string().uuid(),
  provider: z.enum(LOCAL_AGENT_PROVIDERS),
  label: z.string().trim().min(1).max(200),
  /** Pending until its first sign-in; only ready agents are listed. Absent from older hosts. */
  state: z.enum(['pending', 'ready']).optional(),
})
export type AgentInstance = z.infer<typeof agentInstanceSchema>
export const localAgentInstanceStatusSchema = localAgentStatusSchema.merge(agentInstanceSchema)
export type LocalAgentInstanceStatus = z.infer<typeof localAgentInstanceStatusSchema>
