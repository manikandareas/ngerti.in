import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { fastChoicesSchema } from '@/lib/agent/devices/local-runtime/protocol'
import { requireProviderAccess } from '@/lib/agent/providers/access'
import { piProvider, supportedPiModels } from '@/lib/agent/providers/pi-models'
import { assertHarnessCanUseConnection } from '@/lib/agent/providers/turn-dispatch'
import { AppError } from '@/lib/errors'

import { controlRegistry } from './agent-chat-registry'
import { localRuntimeModels } from './local-runtime-catalog'
import { OpenAbAcpClient } from './openab-acp-client'
import { developmentRuntimeEndpoint, requireRuntimeInstance } from './runtime-catalog'
import { resolveDefaultModel } from './runtime-default-model'
import { createRuntimeModelCatalog } from './runtime-model-cache'
import { RUNTIME_MODEL_PROBE } from './runtime-model-probe'
import { resolveTeamRuntimeEndpoints } from './runtime-registry'
import { parseSessionConfigOptions } from './session-config-options'

import type { RuntimeInstance } from './runtime-instances'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'
import type { ProviderConnection, ProviderKind } from '@/lib/agent/providers/types'

export const runtimeModelsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(500),
      name: z.string().min(1).max(200),
      description: z.string().max(1000).optional(),
    }),
  )
  .max(500)
export type RuntimeModel = z.infer<typeof runtimeModelsSchema>[number]
const runtimeModelCatalogSchema = z.object({
  models: runtimeModelsSchema,
  controls: z
    .object({
      // The model these controls were read for; absent when the runtime lists no
      // models and its settings therefore belong to the session, not a model.
      modelId: z.string().min(1).max(500).optional(),
      effort: z
        .array(
          z.object({
            value: z.string().min(1).max(100),
            name: z.string().max(200),
            description: z.string().max(200).optional(),
          }),
        )
        .max(100),
      fast: fastChoicesSchema,
      defaultFast: z.string().max(100).optional(),
      defaultEffort: z.string().max(100).optional(),
    })
    .optional(),
  /** Why there is nothing to choose: the picker says so instead of offering nothing. */
  reason: z.enum(['unreported', 'signed-out', 'undiscovered']).optional(),
})

export type RuntimeModelCatalog = z.infer<typeof runtimeModelCatalogSchema>

/** The control endpoint the agent answers on, or none while it is offline. */
async function controlEndpoint(teamId: string, instance: RuntimeInstance) {
  return instance.kind === 'development'
    ? developmentRuntimeEndpoint(instance.provider, 'control')
    : (await resolveTeamRuntimeEndpoints(teamId, instance.provider, 'control')).find(
        (candidate) => candidate.runtimeId === instance.id,
      )
}

export async function probeConnectedModels(
  teamId: string,
  instance: Pick<RuntimeInstance, 'provider'>,
  endpoint: TeamRuntimeEndpoint | undefined,
  model?: string,
): Promise<RuntimeModelCatalog> {
  if (!endpoint) throw new Error('Runtime offline')
  const client = await controlRegistry.acquire(teamId, endpoint)

  if (!controlRegistry.runtimeJobs(teamId, endpoint).includes('panel'))
    throw new Error('Runtime model discovery requires a newer image')
  const result = await client.runJob(
    {
      jobId: randomUUID(),
      job: 'panel',
      stdin: JSON.stringify({
        runner: RUNTIME_MODEL_PROBE,
        script: '',
        params: { provider: instance.provider, model },
      }),
      env: {},
      timeoutMs: 30_000,
      maxStdoutBytes: 1024 * 1024,
    },
    35_000,
  )

  if (result.timedOut || result.exitCode !== 0 || typeof result.stdout !== 'string')
    throw new Error('Model discovery failed')

  return runtimeModelCatalogSchema.parse(JSON.parse(result.stdout))
}

/** Ask the runtime what a new session of its agent offers; no conversation is involved. */
async function observedModels(
  teamId: string,
  instance: RuntimeInstance,
  selectedModel?: string,
): Promise<RuntimeModelCatalog> {
  const endpoints = await resolveTeamRuntimeEndpoints(teamId, instance.provider)
  const development = developmentRuntimeEndpoint(instance.provider)

  if (development) endpoints.push(development)
  const endpoint = endpoints.find((candidate) => candidate.runtimeId === instance.id)

  if (!endpoint) return { models: [] }
  const client = await OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 5_000 })

  try {
    await client.initialize()
    const result = await client.getAgentConfigOptions(selectedModel)
    const options = parseSessionConfigOptions(result.configOptions)
    const model = options.find((option) => option.kind === 'model')
    const effort = options.find((option) => option.kind === 'effort')
    const speeds = options.find((option) => option.kind === 'fast')

    if (!model?.options.length) return { models: [] }

    return runtimeModelCatalogSchema.parse({
      models: model.options.map((option) => ({
        id: option.value,
        name: option.name,
        description: option.description,
      })),
      controls: {
        modelId: model.currentValue,
        defaultEffort: effort?.currentValue,
        defaultFast: speeds?.currentValue,
        effort:
          effort?.options.map(({ value, name, description }) => ({
            value,
            name,
            ...(description ? { description } : {}),
          })) ?? [],
        fast: speeds?.options.some((o) => o.value === 'off')
          ? speeds.options.map(({ value, name }) => ({ value, name }))
          : [],
      },
    })
  } finally {
    client.close()
  }
}

export async function discoverModels(
  teamId: string,
  instance: RuntimeInstance,
  model?: string,
): Promise<RuntimeModelCatalog> {
  if (instance.kind === 'local') return localRuntimeModels(instance.id, model)
  const endpoint = await controlEndpoint(teamId, instance)

  try {
    const catalog = await probeConnectedModels(teamId, instance, endpoint, model)

    if (catalog.models.length) return catalog
  } catch {
    // An older image without the probe still runs its agent through OpenAB.
  }
  // Runtimes older than the agent probe answer it with an error: they need an update.
  const catalog = await observedModels(teamId, instance, model).catch(() => null)

  return catalog?.models.length
    ? catalog
    : {
        models: [],
        // A runtime that reports none needs its sign-in or an update.
        reason: 'undiscovered',
      }
}

/**
 * A runtime whose models this person may read. The models of a teammate's shared
 * computer come from its own report (localRuntimeModels), so nothing runs there,
 * and its agents are offered wherever a conversation can be placed on it.
 */
export function requireModelRuntimeInstance(
  teamId: string,
  runtimeId: string,
  userId?: string,
  require: typeof requireRuntimeInstance = requireRuntimeInstance,
): Promise<RuntimeInstance> {
  return require(teamId, runtimeId, userId)
}

const readRuntimeModels = createRuntimeModelCatalog({
  requireInstance: requireModelRuntimeInstance,
  discover: async (teamId, instance, model) =>
    resolveDefaultModel(await discoverModels(teamId, instance, model)),
})

/** A computer reports no authenticated Muse catalog before a connection is selected.
 * Keep the key's explicit choices outside the shared discovery cache. The adapter
 * checks the selected ID against the live MSP catalog before sending a prompt. */
export function museModelChoices(
  catalog: RuntimeModelCatalog,
  allowed?: string[],
): RuntimeModelCatalog {
  if (!allowed?.length) return catalog
  const permitted = new Set(
    allowed.filter((id) => id !== 'default' && !id.endsWith('-contributor')),
  )
  const models = catalog.models.length
    ? catalog.models.filter(({ id }) => permitted.has(id))
    : [...permitted].map((id) => ({ id, name: id }))
  const controls = catalog.controls

  return {
    models,
    ...(controls?.modelId && models.some(({ id }) => id === controls.modelId) ? { controls } : {}),
  }
}

/** Pi ACP selects provider/model. The key's allowlist and upstream requests
 * use the provider's bare model IDs, which may themselves contain slashes. */
export function piModelChoices(
  catalog: RuntimeModelCatalog,
  kind: Exclude<ProviderKind, 'muse-code'>,
  allowed?: string[],
): RuntimeModelCatalog {
  const prefix = `${piProvider[kind]}/`
  const known = new Map(catalog.models.map((model) => [model.id, model]))
  const models = supportedPiModels(kind, allowed, [...known.keys()]).map(
    (name) => known.get(prefix + name) ?? { id: prefix + name, name },
  )
  const controls = catalog.controls

  return {
    models,
    ...(controls?.modelId && models.some(({ id }) => id === controls.modelId) ? { controls } : {}),
    ...(!models.length ? { reason: 'undiscovered' as const } : {}),
  }
}

function connectionModels(
  instance: RuntimeInstance,
  connection: ProviderConnection,
  userId: string,
) {
  if (connection.managed) {
    // The catalog belongs to the platform. Listing it never probes a Computer
    // or reads the user's own sign-ins and credentials.
    if (
      connection.managed.runtimeId !== instance.id ||
      instance.local?.ownerUserId !== userId ||
      !instance.local.privateComputer
    )
      throw new AppError(409, 'private_computer_required', 'Choose your assigned private Computer.')

    return piModelChoices({ models: [] }, 'custom-openai', connection.limits?.allowedModels)
  }
  if (
    instance.status === 'active' &&
    (instance.kind === 'external' || instance.local?.online) &&
    instance.provider === 'pi' &&
    connection.provider !== 'muse-code' &&
    instance.proxyModels
  ) {
    const models = instance.proxyModels.map((id) => ({
      id,
      name: id.slice(id.indexOf('/') + 1),
    }))

    return piModelChoices({ models }, connection.provider, connection.limits?.allowedModels)
  }
}

export async function runtimeModelCatalog(
  teamId: string,
  runtimeId: string,
  model?: string,
  userId?: string,
  connectionId?: string,
): Promise<RuntimeModelCatalog> {
  if (!connectionId || !userId) return readRuntimeModels(teamId, runtimeId, model, userId)
  const instance = await requireModelRuntimeInstance(teamId, runtimeId, userId)
  const { connection } = await requireProviderAccess(userId, teamId, connectionId, 'use')

  assertHarnessCanUseConnection(connection, instance.provider)
  const available = connectionModels(instance, connection, userId)

  if (available) return available
  const catalog = await readRuntimeModels(teamId, runtimeId, model, userId)

  return connection.provider === 'muse-code'
    ? museModelChoices(catalog, connection.limits?.allowedModels)
    : piModelChoices(catalog, connection.provider, connection.limits?.allowedModels)
}
