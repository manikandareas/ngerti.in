import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { buildDownloadLinkEmail } from './download-link-email'

const release = 'https://releases.fixture.invalid/desktop'

describe('buildDownloadLinkEmail', () => {
  test('the configured release link appears in both the text and HTML body', () => {
    const saved = config.releases.desktopDownloadUrl

    try {
      config.releases.desktopDownloadUrl = release
      const email = buildDownloadLinkEmail()

      expect(email.text).toContain(release)
      expect(email.html).toContain(`href="${release}"`)
      expect(email.html).not.toContain('/api/desktop/download')
    } finally {
      config.releases.desktopDownloadUrl = saved
    }
  })

  test('the release page link is the first URL in the text body', () => {
    const saved = config.releases.desktopDownloadUrl

    try {
      config.releases.desktopDownloadUrl = release
      expect(buildDownloadLinkEmail().text.match(/https?:\/\/\S+/)?.[0]).toBe(release)
    } finally {
      config.releases.desktopDownloadUrl = saved
    }
  })

  test('does not build an email when no desktop release is configured', () => {
    const saved = config.releases.desktopDownloadUrl

    try {
      config.releases.desktopDownloadUrl = undefined
      expect(buildDownloadLinkEmail).toThrow('No desktop release is configured')
    } finally {
      config.releases.desktopDownloadUrl = saved
    }
  })
})
