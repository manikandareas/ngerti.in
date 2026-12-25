import { crew, seated } from './who'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const row = (sessionId: string, at: string, more: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    title: sessionId,
    avatar: 'cat',
    lastActiveAt: `2026-12-25T${at}:00Z`,
    ...more,
  }) as AgentConversation

const rows = [
  row('old', '01:00'),
  row('chief', '00:10', { isChiefOfStaff: true }),
  row('busy', '00:20'),
  row('gone', '09:00', { archivedAt: '2026-12-25T09:00:00Z' }),
  // Its Task was the last thing anyone worked on.
  row('task', '08:00', { avatar: undefined, parentSessionId: 'busy' }),
]

test('the Chief of Staff comes first, then who worked last', () => {
  expect(crew(rows).map(({ sessionId }) => sessionId)).toEqual(['chief', 'busy', 'old'])
})

test('the first sits in the middle, and an empty seat stays empty', () => {
  expect(seated(crew(rows)).map((bot) => bot?.sessionId)).toEqual([
    undefined,
    'busy',
    'chief',
    'old',
    undefined,
  ])
})
