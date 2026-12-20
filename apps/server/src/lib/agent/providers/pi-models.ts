import type { ProviderConnection, ProviderKind } from './types'

export const piProvider = {
  'openai-api': 'openai',
  'anthropic-api': 'anthropic',
  'custom-openai': 'custom-openai',
} as const

/** Keep the admin's order: the first usable model is Pi's default.
 * Custom endpoints define their own models in the session's models.json. */
export function supportedPiModels(
  kind: Exclude<ProviderKind, 'muse-code'>,
  allowed: string[] | undefined,
  catalog: string[],
) {
  const prefix = piProvider[kind] + '/'

  if (kind === 'custom-openai') return [...new Set(allowed)]
  const known = new Set(
    catalog.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)),
  )

  return allowed?.length ? [...new Set(allowed)].filter((id) => known.has(id)) : [...known]
}

export function providerModelAllowed(
  connection: ProviderConnection,
  model: string,
  catalog?: string[],
) {
  const { provider, limits } = connection
  const allowed = limits?.allowedModels

  if (provider === 'muse-code')
    return (
      !allowed?.length ||
      (allowed.includes(model) && model !== 'default' && !model.endsWith('-contributor'))
    )
  const prefix = piProvider[provider] + '/'

  if (!model.startsWith(prefix)) return false
  const id = model.slice(prefix.length)

  if (catalog || provider === 'custom-openai')
    return supportedPiModels(provider, allowed, catalog ?? []).includes(id)

  return !allowed?.length || allowed.includes(id)
}
