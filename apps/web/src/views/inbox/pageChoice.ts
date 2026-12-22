import { parseChoiceRequest } from '../../components/agent/panel/connectCardModel'
import {
  clickOptions,
  formQuestions,
  ownBody,
} from '../../components/agent/panel/decisionFormModel'

/**
 * A choice answered on the page, of one answer or several: its questions, the
 * body the agent wrote, and the options 1–9 choose when a click answers it.
 * Null for a secret or an integration, which keep their own card.
 */
export function pageChoice(input: unknown, typed: boolean) {
  const choice = parseChoiceRequest(input)

  if (!choice) return null
  const questions = formQuestions(choice)

  if (!typed && !questions.some((q) => q.options.length > 0)) return null
  const clicked = clickOptions(questions)

  return {
    questions,
    body: ownBody(choice.body, choice.questions),
    keyOptions: clicked?.length ? clicked : undefined,
  }
}
