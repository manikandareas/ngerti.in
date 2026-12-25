import { answersOnTap, emptyDraft, pick, toChoice } from './draft'

import type { Decision } from './decisions'

const ask = (request: object) => ({ request }) as unknown as Decision

test('a single choice answers on tap, everything else waits for a button', () => {
  expect(answersOnTap(ask({ options: ['a', 'b'] }))).toBe(true)
  expect(answersOnTap(ask({ options: ['a', 'b'], multiSelect: true }))).toBe(false)
  expect(answersOnTap(ask({}))).toBe(false)
  expect(
    answersOnTap(ask({ questions: [{ question: '1', options: ['a'] }, { question: '2' }] })),
  ).toBe(false)
})

test('several choices are sent together, and can be taken back', () => {
  const card = ask({ options: ['a', 'b'], multiSelect: true })
  const both = pick(pick(emptyDraft(card), 0, 'a', true), 0, 'b', true)

  expect(toChoice(card, emptyDraft(card))).toBeNull()
  expect(toChoice(card, both)).toEqual({ kind: 'reply', choices: ['a', 'b'] })
  expect(toChoice(card, pick(both, 0, 'a', true))).toEqual({ kind: 'reply', choices: ['b'] })
})

test('questions asked together need every answer', () => {
  const card = ask({ questions: [{ question: '1', options: ['a', 'b'] }, { question: '2' }] })
  const first = pick(emptyDraft(card), 0, 'a')

  expect(toChoice(card, first)).toBeNull()
  expect(toChoice(card, [first[0], { picked: [], text: ' ya ' }])).toEqual({
    kind: 'reply',
    questions: [{ choices: ['a'] }, { text: 'ya' }],
  })
})
