import { describe, expect, test } from 'bun:test'

import { inviteLandingPage } from './invite-landing'

describe('inviteLandingPage', () => {
  test('names the team and offers open + download actions', () => {
    const html = inviteLandingPage('Acme')

    expect(html).toContain('Join <b>Acme</b> on Ngertiin')
    expect(html).toContain('href="ngertiin://open"')
    expect(html).toContain('href="http://127.0.0.1:8331/download"')
    // The auto-launch script fires the same deep link the button offers.
    expect(html).toContain('location.href = "ngertiin://open"')
  })

  test('falls back to a generic heading without a team name', () => {
    for (const value of [null, '', '   ']) {
      expect(inviteLandingPage(value)).toContain('Join your team on Ngertiin')
    }
  })

  test('escapes HTML in the team name', () => {
    const html = inviteLandingPage('<script>alert(1)</script>')

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
