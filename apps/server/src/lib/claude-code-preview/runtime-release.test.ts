import { expect, test } from 'bun:test'

import { config } from '@/config'

import { IMAGE_PROVIDERS } from './runtime-provider'
import {
  NGERTIIN_RUNTIME_REPOSITORY,
  newerRuntimeVersion,
  runtimeVersionAtLeast,
  stableRuntimeVersion,
  latestRuntimeRelease,
  resetRuntimeReleaseCache,
} from './runtime-release'

type FetchInput = string | URL | Request

test('release comparisons use numeric semver and never offer downgrades or prereleases', () => {
  expect(newerRuntimeVersion('0.1.10', '0.1.9')).toBe(true)
  expect(newerRuntimeVersion('0.2.0', '0.1.99')).toBe(true)
  expect(newerRuntimeVersion('0.1.3', '0.1.3')).toBe(false)
  expect(newerRuntimeVersion('0.1.3', '0.1.4')).toBe(false)
  expect(newerRuntimeVersion('0.1.5-beta.1', '0.1.4')).toBe(false)
  expect(stableRuntimeVersion('latest')).toBe(false)
  expect(stableRuntimeVersion(undefined)).toBe(false)
})

test('a floor is met by its own version and everything newer, and by nothing else', () => {
  expect(runtimeVersionAtLeast('0.95.0', '0.95.0')).toBe(true)
  expect(runtimeVersionAtLeast('0.94.9', '0.95.0')).toBe(false)
  expect(runtimeVersionAtLeast('0.100.0', '0.95.0')).toBe(true)
  expect(runtimeVersionAtLeast('1.0.0', '0.95.0')).toBe(true)
  // Never guessed at: a prerelease or an unparseable value is no version at all.
  expect(runtimeVersionAtLeast('0.95.0-beta.1', '0.95.0')).toBe(false)
  expect(runtimeVersionAtLeast('dev', '0.95.0')).toBe(false)
})

test('runtime discovery uses the configured feed, skips other releases, and follows pages', async () => {
  resetRuntimeReleaseCache()
  const originalFetch = globalThis.fetch
  const savedFeed = config.releases.feedUrl
  const feed = 'https://feed.fixture.invalid/releases'
  const changelog = 'https://release.fixture.invalid/runtime-v0.1.10'

  config.releases.feedUrl = feed
  const image = (version: string, provider = 'codex') =>
    `${NGERTIIN_RUNTIME_REPOSITORY}:${version}-${provider}`
  const requests: string[] = []
  let responses: Response[] = []

  globalThis.fetch = (async (url: FetchInput) => {
    requests.push(url instanceof Request ? url.url : String(url))
    const response = responses.shift()

    if (!response) throw new Error('Unexpected request')

    return response
  }) as typeof fetch

  try {
    responses = [
      Response.json(
        [
          { tag_name: 'desktop-v99.0.0' },
          { tag_name: 'v88.0.0' },
          { tag_name: 'runtime-v9.0.0', draft: true },
          { tag_name: 'runtime-v8.0.0', prerelease: true },
          { tag_name: 'runtime-v7.0.0-beta.1' },
        ],
        { headers: { link: `<${feed}?page=2>; rel="next"` } },
      ),
      Response.json([{ tag_name: 'runtime-v0.1.10', body: image('0.1.10'), html_url: changelog }]),
    ]
    expect(await latestRuntimeRelease('codex', true)).toEqual({
      version: '0.1.10',
      url: changelog,
      body: image('0.1.10'),
    })
    expect(requests).toEqual([`${feed}?per_page=100&page=1`, `${feed}?per_page=100&page=2`])
    expect(await latestRuntimeRelease('claude-code')).toBeNull()
    expect(requests).toHaveLength(2)

    resetRuntimeReleaseCache()
    responses = [Response.json([])]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    expect(requests).toHaveLength(3)

    resetRuntimeReleaseCache()
    responses = [new Response('', { status: 403 })]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    responses = [Response.json({ unexpected: true })]
    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    resetRuntimeReleaseCache()
    config.releases.feedUrl = undefined
    const count = requests.length

    expect(await latestRuntimeRelease('codex', true)).toBeNull()
    expect(requests).toHaveLength(count)
  } finally {
    globalThis.fetch = originalFetch
    config.releases.feedUrl = savedFeed
    resetRuntimeReleaseCache()
  }
})

test('each provider follows the newest release that published it', async () => {
  resetRuntimeReleaseCache()
  const originalFetch = globalThis.fetch
  const savedFeed = config.releases.feedUrl

  config.releases.feedUrl = 'https://feed.fixture.invalid/releases'
  const image = (version: string, provider: string) =>
    `${NGERTIIN_RUNTIME_REPOSITORY}:${version}-${provider}`

  globalThis.fetch = (async (_url: FetchInput) =>
    Response.json([
      {
        tag_name: 'runtime-v0.2.1',
        body: image('0.2.1', 'claude-code'),
        html_url: ['javascript', 'invalid'].join(':'),
      },
      {
        tag_name: 'runtime-v0.2.0',
        body: IMAGE_PROVIDERS.map((provider) => image('0.2.0', provider)).join('\n'),
      },
    ])) as typeof fetch

  try {
    expect(await latestRuntimeRelease('claude-code', true)).toMatchObject({
      version: '0.2.1',
      url: '',
    })
    for (const provider of IMAGE_PROVIDERS.filter((provider) => provider !== 'claude-code'))
      expect(await latestRuntimeRelease(provider)).toMatchObject({ version: '0.2.0', url: '' })
  } finally {
    globalThis.fetch = originalFetch
    config.releases.feedUrl = savedFeed
    resetRuntimeReleaseCache()
  }
})
