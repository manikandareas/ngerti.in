// Test-only configured release feed; never contacts a deployment or registry.
import { config } from '@/config'

import { IMAGE_PROVIDERS } from './runtime-provider'
import {
  latestRuntimeRelease,
  NGERTIIN_RUNTIME_REPOSITORY,
  resetRuntimeReleaseCache,
} from './runtime-release'

import type { OpenAbProvider } from './runtime-provider'

const realFetch = globalThis.fetch
const originalFeedUrl = config.releases.feedUrl
const feedUrl = 'https://feed.fixture.invalid/releases'

export type RuntimeFeed = {
  version?: string
  advertises?: OpenAbProvider[]
}

export function runtimeFeedRequests(): number {
  return requests
}

let requests = 0

function serve({ version, advertises = IMAGE_PROVIDERS }: RuntimeFeed): void {
  requests = 0
  config.releases.feedUrl = feedUrl
  globalThis.fetch = (async (input: string | URL | Request) => {
    requests++
    const url = new URL(input instanceof Request ? input.url : String(input))

    if (url.origin + url.pathname !== feedUrl) throw new Error('Unexpected release feed request')

    return version
      ? Response.json([{
          tag_name: `runtime-v${version}`,
          body: advertises.map((provider) => `${NGERTIIN_RUNTIME_REPOSITORY}:${version}-${provider}`).join('\n'),
          html_url: `https://release.fixture.invalid/runtime-v${version}`,
        }])
      : new Response('', { status: 503 })
  }) as typeof fetch
}

export async function publishRuntimeRelease(spec: RuntimeFeed = {}): Promise<void> {
  resetRuntimeReleaseCache()
  serve(spec)
  await latestRuntimeRelease('claude-code')
}

export async function refreshRuntimeRelease(spec: RuntimeFeed = {}): Promise<void> {
  serve(spec)
  await latestRuntimeRelease('claude-code', true)
}

export function restoreRuntimeReleases(): void {
  resetRuntimeReleaseCache()
  globalThis.fetch = realFetch
  config.releases.feedUrl = originalFeedUrl
}
