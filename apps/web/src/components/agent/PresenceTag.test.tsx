import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { PresenceTag } from './PresenceTag'

import type { BotPresence } from '../../api'

const tag = (presence: BotPresence) =>
  renderToStaticMarkup(createElement(PresenceTag, { presence }))

test("a Bot's row says whether it can reply, in the runtime menu's colours", () => {
  const cases: [BotPresence, string, string][] = [
    [{ state: 'online' }, 'cb-led-on', 'Online'],
    [{ state: 'busy' }, 'cb-led-on', 'Busy'],
    [{ state: 'offline', reason: 'computer_offline' }, 'cb-led-off', 'Offline'],
    [{ state: 'offline', reason: 'sign_in_required' }, 'cb-led-wait', 'Needs sign-in'],
    [{ state: 'offline', reason: 'usage_limit' }, 'cb-led-wait', 'Out of usage'],
    [{ state: 'offline', reason: 'runtime_deleted' }, 'cb-led-off', 'Unavailable'],
    [{ state: 'offline', reason: 'owner_removed' }, 'cb-led-off', 'Unavailable'],
  ]

  for (const [presence, color, word] of cases) {
    const html = tag(presence)

    assert.ok(html.includes(color) && html.includes(word), html)
  }
})
