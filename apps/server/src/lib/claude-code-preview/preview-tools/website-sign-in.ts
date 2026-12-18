import { z } from 'zod'

import { toolResult } from '@/lib/mcp/protocol'
import { protectedTab, requestAccess } from '@/lib/website-credentials/access'
import { devices, onlineSince, reportUrl } from '@/lib/website-credentials/store'
import { privateWebsiteChat } from '@/lib/website-credentials/work'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'

const label = z.string().min(1).max(160).optional()
// Accept the previous two-step contract from already-running clients only.
const purpose = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
const parameters = z.union([
  z.object({ label, purpose }).strict(),
  z.object({ action: z.literal('open'), label }).strict(),
  z
    .object({
      action: z.literal('request'),
      label,
      tab: z.string().regex(/^[a-f0-9]{64}$/),
      purpose,
    })
    .strict(),
])

const hidden: PreviewToolModule = { definitions: [], handlers: () => ({}) }

export async function websiteSignInModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  const loginUrl = reportUrl()

  if (
    !loginUrl ||
    ctx.slackThread ||
    ctx.sharedChannel ||
    ctx.groupRoutineChannelId ||
    (ctx.activeChannelId && !(await privateWebsiteChat(ctx, ctx.sessionId, ctx.activeChannelId))) ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId) ||
    !(await devices().findOne(
      {
        teamId: ctx.teamId,
        userId: ctx.userId,
        state: 'ready',
        'portal.loginUrl': loginUrl,
        lastSeen: { $gte: onlineSince() },
      },
      { projection: { _id: 1 } },
    ))
  )
    return hidden

  return {
    definitions: [
      {
        name: 'website_sign_in',
        description:
          'Use only to retrieve the configured attendance report. Request one private sign-in in a single call with only a short purpose. Never include an account, login value, code or URL. When waiting, end the dependent work now. The system resumes it once. Never poll or retry.',
        inputSchema: {
          type: 'object',
          required: ['purpose'],
          additionalProperties: false,
          properties: {
            label: {
              type: 'string',
              maxLength: 160,
              description: 'Describe this step without personal or login information.',
            },
            purpose: { type: 'string', minLength: 1, maxLength: 240 },
          },
        },
      },
    ],
    handlers: (context) => ({
      website_sign_in: async (args) => {
        const data = parameters.safeParse(args)

        if (!data.success) return toolResult({ status: 'unavailable' })
        const input = data.data

        if (!('purpose' in input)) {
          const target = await protectedTab(context)

          return toolResult(target ? { tab: target.contextId } : { status: 'unavailable' })
        }

        const tab = 'tab' in input ? input.tab : undefined

        return toolResult({ status: await requestAccess(context, tab, input.purpose) })
      },
    }),
  }
}
