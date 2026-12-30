import { z } from 'zod'

const label = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe('Short step label in the conversation language.')
const channelId = z.string().uuid().describe('The channelId from the channel wake-up.')

export const read = z.object({ label, channelId }).strict()
export const post = z
  .object({
    label,
    channelId,
    text: z
      .string()
      .trim()
      .min(1)
      .max(20_000)
      .describe(
        'Keep one answer together in a concise message. Reply separately to distinct requests. No headings or long tables.',
      ),
    files: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe('Transfer group ids you pushed (e.g. with transfer-push.sh), shown as file cards.'),
    replyTo: z
      .number()
      .int()
      .optional()
      .describe('The index of the one message you answer: your post quotes it, as in its thread.'),
  })
  .strict()
export const create = z
  .object({
    label,
    name: z.string().trim().min(1).max(200).describe('Channel name, shown in the sidebar.'),
    people: z
      .array(z.string().trim().min(1))
      .min(1)
      .max(20)
      .describe('Team members to invite, by user id or email.'),
    agents: z
      .array(z.string().min(1))
      .max(20)
      .optional()
      .describe('Other agent sessions to add. Each must belong to this conversation’s owner.'),
    message: z
      .string()
      .trim()
      .min(1)
      .max(20_000)
      .optional()
      .describe('Your first message in the channel, e.g. why you opened it.'),
  })
  .strict()
