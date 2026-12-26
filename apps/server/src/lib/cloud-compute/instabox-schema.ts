import { z } from 'zod'

export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
export const spec = z.object({
  vcpus: z.number().int(),
  memMiB: z.number().int(),
  persistentDiskGiB: z.number().int(),
  gpus: z.number().optional(),
})
export const machine = z.object({
  id,
  state: z.string(),
  desiredState: z.string(),
  spec,
  orgId: id.optional(),
  createdAt: z.string(),
  template: z.object({ id: z.string().min(1).max(256), version: z.string(), digest: z.string() }),
  snapshot: z.object({ id }).nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  storage: z.object({
    mountPath: z.string(),
    persistent: z.boolean(),
    sizeGiB: z.number(),
    synced: z.boolean(),
    snapshotSeq: z.number().optional(),
  }),
  runtime: z.object({ ready: z.boolean(), processesPreserved: z.boolean().optional() }),
  vault: z.boolean().optional(),
  free: z.boolean().optional(),
  autoSuspendedAt: z.string().nullish(),
  operationId: id.nullish(),
  maxRunMinutes: z.number().int(),
  autoSuspendAfterSeconds: z.number().nullish(),
  runStartedAt: z.string().nullish(),
  deleteAt: z.string().nullish(),
  networkPolicy: z
    .object({
      outbound: z.string(),
      allowDomains: z.array(z.string()).nullish(),
      allowCidrs: z.array(z.string()).nullish(),
    })
    .nullish(),
})
export const operation = z.object({
  id,
  machineId: id,
  type: z.string(),
  state: z.enum(['queued', 'running', 'succeeded', 'failed']),
})
export const snapshot = z.object({
  id,
  sourceMachineId: id,
  sourceSnapshotSeq: z.number().int().nonnegative().optional(),
  dataSizeBytes: z.number().int().nonnegative().optional(),
  template: z.object({ digest: z.string() }).optional(),
  status: z.string(),
  orgId: id,
  name: z.string(),
})
export const workspace = z.object({ id, tier: z.string(), allowedSpecs: z.array(spec) })

const metric = z.number().finite().nonnegative()
const row = z.object({
  id,
  free: z.boolean(),
  runningSeconds: metric,
  vcpuSeconds: metric,
  memGiBSeconds: metric,
  diskGiBSeconds: metric,
  egressBytes: metric,
  computeUSD: metric,
  diskUSD: metric,
  egressUSD: metric,
  deletedAt: z.string().datetime().nullish(),
})
export const usagePage = z.object({ total: z.number().int().nonnegative(), machines: z.array(row) })

export type Machine = z.infer<typeof machine>
export type SupplierOp = z.infer<typeof operation>
export type Size = z.infer<typeof spec>
export const PILOT_SIZE = { vcpus: 2, memMiB: 4096, persistentDiskGiB: 20 }

export function fits(actual: Size, required = PILOT_SIZE) {
  return (
    actual.vcpus === required.vcpus &&
    actual.memMiB === required.memMiB &&
    actual.persistentDiskGiB === required.persistentDiskGiB &&
    !actual.gpus
  )
}
