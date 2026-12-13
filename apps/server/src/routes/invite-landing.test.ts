import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { inviteLandingPage } from './invite-landing'

describe('inviteLandingPage', () => {
  test('names the team and offers open + configured download actions', () => {
    const saved = config.releases.desktopDownloadUrl

    try {
      config.releases.desktopDownloadUrl = 'https://releases.fixture.invalid/desktop'
      const html = inviteLandingPage('Acme')

      expect(html).toContain('Join <b>Acme</b> on Ngertiin')
      expect(html).toContain('href="ngertiin://open"')
      expect(html).toContain('href="https://releases.fixture.invalid/desktop">Download Ngertiin')
      expect(html).toContain('location.href = "ngertiin://open"')
    } finally {
      config.releases.desktopDownloadUrl = saved
    }
  })

  test('without a published desktop release, offers the workspace instead', () => {
    const saved = config.releases.desktopDownloadUrl

    try {
      config.releases.desktopDownloadUrl = undefined
      const html = inviteLandingPage('Acme')

      expect(html).toContain('>Open workspace</a>')
      expect(html).not.toContain('>Download Ngertiin</a>')
    } finally {
      config.releases.desktopDownloadUrl = saved
    }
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
