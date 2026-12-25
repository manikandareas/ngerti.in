import type { Choice, Decision } from './decisions'

type Reply = { choices?: string[]; text?: string }
export type Question = { question?: string; options?: string[]; multiSelect?: boolean }
/** What a person picked and typed so far, one entry per question on the card. */
export type Draft = { picked: string[]; text: string }[]

/** A card asks one question, or several under one headline. */
export const questionsOf = ({ request }: Decision): Question[] =>
  request?.questions?.length
    ? request.questions
    : [{ options: request?.options, multiSelect: request?.multiSelect }]

/** A secret with several fields has one entry for each. */
export const emptyDraft = (decision: Decision): Draft =>
  (decision.request?.fields ?? questionsOf(decision)).map(() => ({ picked: [], text: '' }))

/** One question with single choices needs no "Kirim": the tap is the answer. */
export const answersOnTap = (decision: Decision): boolean => {
  const [first, ...rest] = questionsOf(decision)

  return !rest.length && Boolean(first.options?.length) && !first.multiSelect
}

/** The answer to send, or null while a question is still open. */
export function toChoice(decision: Decision, draft: Draft): Choice | null {
  const replies = draft.map(({ picked, text }): Reply => ({
    ...(picked.length ? { choices: picked } : {}),
    ...(text.trim() ? { text: text.trim() } : {}),
  }))

  if (replies.some((reply) => !reply.choices && !reply.text)) return null

  return decision.request?.questions?.length
    ? { kind: 'reply', questions: replies }
    : { kind: 'reply', ...replies[0] }
}

export function pick(draft: Draft, at: number, option: string, many = false): Draft {
  return draft.map((entry, i) => {
    if (i !== at) return entry
    const { picked } = entry
    const on = picked.includes(option)

    if (!many) return { ...entry, picked: on ? [] : [option] }

    return { ...entry, picked: on ? picked.filter((item) => item !== option) : [...picked, option] }
  })
}
