import { fits, SupplierError } from './instabox'

import type { InstaBox, Machine, Size } from './instabox'

type Supplier = Pick<InstaBox, 'read' | 'snapshots' | 'act' | 'operation'>
type Checkpoint = {
  machineId: string
  workspace: string
  templateDigest: string
  snapshotId: string
  snapshotSeq: number
  spec: Size
  allocation: string
  tag: 'allocation' | 'ngertiinProbe'
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new SupplierError(409, 'restore_unconfirmed')
}

function stopped(machine: Machine, target: Checkpoint) {
  check(
    machine.state === 'stopped' &&
      machine.desiredState === 'stopped' &&
      !machine.operationId &&
      !machine.runStartedAt &&
      machine.id === target.machineId &&
      machine.orgId === target.workspace &&
      machine.metadata?.[target.tag] === target.allocation &&
      machine.template.digest === target.templateDigest &&
      machine.storage.persistent &&
      machine.storage.synced &&
      machine.storage.mountPath === '/data' &&
      machine.storage.sizeGiB === target.spec.persistentDiskGiB &&
      fits(machine.spec, target.spec),
  )
}

async function checkpoint(api: Supplier, target: Checkpoint) {
  const [snapshot, ...other] = (await api.snapshots()).filter((s) => s.id === target.snapshotId)

  check(
    snapshot?.status === 'ready' &&
      !other.length &&
      snapshot.sourceMachineId === target.machineId &&
      snapshot.orgId === target.workspace &&
      snapshot.template?.digest === target.templateDigest &&
      target.snapshotSeq > 0 &&
      snapshot.sourceSnapshotSeq === target.snapshotSeq &&
      snapshot.dataSizeBytes === target.spec.persistentDiskGiB * 1024 ** 3,
  )

  return snapshot
}

// Offline maintenance only. The caller has already persisted the target,
// snapshot, approval and key. Never substitute the base template or start a VM.
export async function restoreStoppedDisk(api: Supplier, target: Checkpoint, key: string) {
  const current = await api.read(target.machineId)

  stopped(current, target)
  const snapshot = await checkpoint(api, target)
  const result = await api.act(current.id, 'restore', key, snapshot.id)

  check(result.type === 'restore' && result.machineId === target.machineId)

  return result
}

// On an uncertain reply use only the stored operation receipt. A fresh
// generation and fresh host credential are still required for the next start.
export async function confirmRestoredDisk(api: Supplier, target: Checkpoint, operationId: string) {
  const receipt = await api.operation(operationId)

  check(
    receipt.id === operationId &&
      receipt.type === 'restore' &&
      receipt.state === 'succeeded' &&
      receipt.machineId === target.machineId,
  )
  await checkpoint(api, target)
  const current = await api.read(target.machineId)

  stopped(current, target)
  check(current.snapshot?.id === target.snapshotId)

  return current
}
