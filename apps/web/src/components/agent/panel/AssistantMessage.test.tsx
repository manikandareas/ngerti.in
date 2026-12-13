import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { AssistantMessage } from './AssistantMessage'
import { CollapsedWorkView } from './partChrome'

import type { Message } from './model'
import type { ToolPart } from './parts'

const notice =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

function rendered(errorText: string, streaming: boolean, toolName = 'Bash') {
  const message: Message = {
    id: 'reply',
    role: 'assistant',
    createdAt: 2,
    parts: [
      {
        type: 'tool',
        toolCallId: 'command',
        toolName,
        state: 'output-error',
        input: toolName ? { command: 'printf test' } : {},
        errorText,
      },
      { type: 'text', text: 'Ready for your next request.' },
    ],
  }
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(AssistantMessage, { message, streaming, now: 2 }),
    ),
  )
  const window = new Window()

  window.document.body.innerHTML = html

  return window.document
}

for (const streaming of [true, false])
  test(`superseded approval guidance stays visible outside folded work (streaming=${streaming})`, () => {
    const document = rendered(notice, streaming)
    const line = document.querySelector('[role="status"]')

    assert.equal(
      line?.textContent,
      'Not run: a new message cancelled the approval for "printf test". Ask again if you still want it.',
    )
    assert.equal(line?.closest('[aria-hidden="true"], [inert]'), null)
    assert.equal(document.querySelectorAll('[role="status"]').length, 1)
  })

test('a normal denial or stop is not described as a new-message cancellation', () => {
  for (const reason of ['Permission denied', 'Permission request was cancelled'])
    assert.equal(rendered(reason, false).querySelector('[role="status"]'), null)
})

for (const streaming of [true, false])
  test(`activity precedes the cancellation reason and the reply follows (streaming=${streaming})`, () => {
    const document = rendered(notice, streaming)
    const activity = document.querySelector('[data-chat-fold]')
    const line = document.querySelector('[role="status"]')

    assert.ok(activity && line)
    assert.ok(activity.compareDocumentPosition(line) & 4, 'activity must precede the outcome')
    assert.ok(
      document.body.textContent.indexOf('Not run:') <
        document.body.textContent.indexOf('Ready for your next request.'),
    )
  })

test('an approval without an action label still explains the cancelled request', () => {
  const document = rendered(notice, false, '')

  assert.equal(
    document.querySelector('[role="status"]')?.textContent,
    'Not run: a new message cancelled the pending approval. Ask again if you still want it.',
  )
})

test('historical errors remain folded with pixels only on the parent header', () => {
  const document = rendered('Command failed', false)
  const toggle = document.querySelector('[data-chat-fold-toggle]')

  assert.equal(toggle?.getAttribute('aria-expanded'), 'false')
  assert.match(toggle?.textContent ?? '', /1 error/)
  assert.equal(toggle?.querySelectorAll('.tt-px').length, 1)
  assert.equal(toggle?.querySelector('.tt-px')?.getAttribute('data-kind'), 'fail')
  assert.equal(document.querySelectorAll('.tt-px').length, 1)
  assert.doesNotMatch(document.body.textContent, /Command failed/)
})

test('one parent pixel reflects aggregate state, prioritizing approval and ongoing work', () => {
  const tool = (state: ToolPart['state']): ToolPart => ({
    type: 'tool',
    toolName: 'Bash',
    toolCallId: state,
    state,
  })
  const cases: [ToolPart['state'][], string][] = [
    [['output-available', 'output-available'], 'ok'],
    [['output-available', 'output-error'], 'fail'],
    [['output-error', 'input-streaming'], 'run'],
    [['input-streaming', 'approval-requested'], 'wait'],
  ]

  for (const [states, kind] of cases) {
    const html = renderToStaticMarkup(
      createElement(CollapsedWorkView, {
        seconds: 3,
        steps: states.map(tool),
        children: () => null,
      }),
    )
    const window = new Window()

    window.document.body.innerHTML = html
    const dots = window.document.querySelectorAll('[data-chat-fold-toggle] .tt-px')

    assert.equal(dots.length, 1)
    assert.equal(dots[0]?.getAttribute('data-kind'), kind)
  }
})
