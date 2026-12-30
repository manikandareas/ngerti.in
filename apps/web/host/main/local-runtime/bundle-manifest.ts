import { lstatSync, realpathSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { LOCAL_AGENT_PROVIDERS } from './providers.ts'

import type { LocalRuntimeBundle } from './config.ts'

type Manifest = {
  openab?: unknown
  openabCommit?: unknown
  adapters?: Record<string, { entry?: unknown; version?: unknown } | undefined>
}

export function bundleFromManifest(root: string, manifest: Manifest): LocalRuntimeBundle | null {
  const openab = process.platform === 'win32' ? 'openab.exe' : 'openab'
  if (manifest.openab !== openab) return null
  const adapters: LocalRuntimeBundle['adapters'] = {}

  for (const provider of LOCAL_AGENT_PROVIDERS) {
    const adapter = manifest.adapters?.[provider]

    if (typeof adapter?.entry !== 'string' || typeof adapter.version !== 'string') continue
    if (
      /[\\:]/u.test(adapter.entry) ||
      adapter.entry.split('/').some((part) => !part || part === '.' || part === '..')
    )
      return null
    const dir = path.join(root, 'adapters', provider)

    adapters[provider] = {
      entry: path.join(dir, adapter.entry),
      bridge: path.join(dir, 'mcp-http-bridge.mjs'),
      version: adapter.version,
    }
  }

  return {
    root,
    openab: path.join(root, openab),
    adapters,
    ...(typeof manifest.openabCommit === 'string' ? { openabCommit: manifest.openabCommit } : {}),
  }
}

/** The bundle staged at `root`, less any adapter whose files are missing; null without openab. */
export function readBundle(root: string): LocalRuntimeBundle | null {
  try {
    const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8')) as Manifest
    const bundle = bundleFromManifest(root, manifest)

    const base = realpathSync(root)
    const contained = (file: string) => {
      try {
        const relative = path.relative(base, realpathSync(file))
        return (
          !path.isAbsolute(relative) &&
          !relative.split(path.sep).includes('..') &&
          lstatSync(file).isFile()
        )
      } catch {
        return false
      }
    }
    if (!bundle || !contained(bundle.openab)) return null
    for (const provider of LOCAL_AGENT_PROVIDERS) {
      const adapter = bundle.adapters[provider]

      if (adapter && (!contained(adapter.entry) || !contained(adapter.bridge)))
        delete bundle.adapters[provider]
    }

    return bundle
  } catch {
    return null
  }
}
