import { z } from 'zod'

import { toolResult } from '@/lib/mcp/protocol'
import { protectedTab, requestAccess } from '@/lib/website-credentials/access'
import { devices, onlineSince, reportUrl } from '@/lib/website-credentials/store'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'

const label = z.string().min(1).max(160).optional()
const parameters = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), label }).strict(),
  z
    .object({
      action: z.literal('request'),
      label,
      tab: z.string().regex(/^[a-f0-9]{64}$/),
      purpose: z
        .string()
        .trim()
        .min(1)
        .max(240)
        .regex(/^[^\p{Cc}\p{Cf}]+$/u),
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
    ctx.activeChannelId ||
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
          'Use only to retrieve the configured attendance report. Open its protected context with action open. Then request one login with the returned tab reference and a short purpose. Never include an account, login value, code or URL. When waiting, end the dependent work now. The system resumes it once. Never poll or retry.',
        inputSchema: {
          type: 'object',
          required: ['action'],
          additionalProperties: false,
          properties: {
            label: {
              type: 'string',
              maxLength: 160,
              description: 'Describe this step without personal or login information.',
            },
            action: { type: 'string', enum: ['open', 'request'] },
            tab: { type: 'string' },
            purpose: { type: 'string', maxLength: 240 },
          },
        },
      },
    ],
    handlers: (context) => ({
      website_sign_in: async (args) => {
        const data = parameters.safeParse(args)

        if (!data.success) return toolResult({ status: 'unavailable' })
        const input = data.data

        if (input.action === 'open') {
          const target = await protectedTab(context)

          return toolResult(target ? { tab: target.contextId } : { status: 'unavailable' })
        }

        return toolResult({ status: await requestAccess(context, input.tab, input.purpose) })
      },
    }),
  }
}
