// Used only by the offline operator command and its synthetic transport tests.
// A probe has one workspace, one VM and one durable order. It never enrolls users.
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

import { PILOT_SIZE, SupplierError } from './instabox'
import {
  approval,
  check,
  checkProtection,
  FREE_SIZE,
  MINUTE,
  preflight,
  registry,
} from './qualification-policy'
import { confirmRestoredDisk, restoreStoppedDisk } from './restore-disk'

import type { InstaBox, SupplierOp } from './instabox'
import type { Approval } from './qualification-policy'

type Log = (step: string, fields?: Record<string, unknown>) => void
const marker = '/data/ngertiin-probe.csv'
const keep = `test "$(tail -1 ${marker})" = Tea,24`
const sealed = { outbound: 'restricted', allowDomains: [] }

class Trial {
  readonly token = randomUUID()
  readonly name = `ng-probe-${this.token.slice(0, 12)}`
  readonly created = Date.now()
  ordered = false
  machineId?: string
  sealed: boolean
  constructor(
    readonly api: InstaBox,
    readonly plan: Approval,
    readonly record: Log,
  ) {
    this.sealed = plan.mode === 'pilot'
  }
  key(step: string) {
    if (!step.startsWith('cleanup')) check(Date.now() < this.created + 20 * MINUTE, 'probe_expired')
    const key = randomUUID()

    this.record(step, { key })

    return key
  }
  async finish(op: SupplierOp) {
    const start = Date.now()
    let result = op

    this.record('receipt', { operationId: op.id, machineId: op.machineId, action: op.type })
    while (result.state === 'running' || result.state === 'queued') {
      check(Date.now() - start < 180_000, 'operation_timeout')
      await wait(1500)
      result = await this.api.operation(op.id)
    }
    check(
      result.state === 'succeeded' && result.machineId === op.machineId && result.type === op.type,
      'operation_failed',
    )
    this.record('confirmed', { action: op.type, elapsedMs: Date.now() - start })
  }
  async read(machineId: string) {
    const vm = await this.api.read(machineId)

    check(
      vm.orgId === this.plan.workspace && vm.metadata?.ngertiinProbe === this.token,
      'unowned_resource',
    )
    checkProtection(vm, this.plan, this.created, this.sealed)

    return vm
  }
  async act(machineId: string, action: 'start' | 'stop' | 'suspend' | 'resume') {
    const start = Date.now()

    await this.finish(await this.api.act(machineId, action, this.key(action)))
    const expected = { start: 'running', resume: 'running', stop: 'stopped', suspend: 'suspended' }[
      action
    ]
    const vm = await this.read(machineId)

    check(
      vm.state === expected && vm.desiredState === expected && !vm.autoSuspendedAt,
      'state_mismatch',
    )
    if (expected === 'running') check(vm.runtime.ready, 'runtime_not_ready')
    this.record('latency', { action, elapsedMs: Date.now() - start })
  }
  async synced(machineId: string) {
    for (let i = 0; i < 40; i++) {
      const vm = await this.read(machineId)

      check(vm.state === 'stopped', 'stop_unconfirmed')
      if (vm.storage.synced && vm.storage.snapshotSeq) return vm.storage.snapshotSeq
      await wait(1500)
    }
    throw new SupplierError(409, 'disk_sync_timeout')
  }
  async command(machineId: string, label: string, cmd: string) {
    const result = await this.api.exec(machineId, this.key(label), cmd, {}, 90)

    check(!result.timedOut && result.exitCode === 0, 'tool_failed')
    this.record('tool_completed', { label })
  }
  async tool(machineId: string, script: string) {
    const { api, token } = this

    await api.lease(machineId, token, this.key('active'), 120)
    if (!this.sealed) {
      await this.command(
        machineId,
        'install',
        'umask 077 && mkdir -m 700 "$HOME/.ng-probe" && npm install --prefix "$HOME/.ng-probe" --ignore-scripts --no-audit --no-fund --no-package-lock --fetch-retries=1 --registry=https://registry.npmjs.org @earendil-works/pi-coding-agent@1.8.0',
      )
      await api.update(machineId, this.key('restrict'), { networkPolicy: sealed })
      this.sealed = true
      await this.read(machineId)
    }
    const path =
      this.plan.mode === 'pilot' ? '/opt/ngertiin/bin' : '$HOME/.ng-probe/node_modules/.bin'

    await api.lease(machineId, token, this.key('renew'), 120)
    await this.command(
      machineId,
      'pi',
      [
        'set -eu',
        `export PATH="${path}:$PATH"`,
        'test "$(pi --version)" = 1.8.0',
        `printf "item,amount\\nApples,23\\nTea,24\\n" > ${marker}`,
        "node --input-type=module <<'ENDPI'",
        script,
        'ENDPI',
      ].join('\n'),
    )
    await api.lease(machineId, token, this.key('release'), 0)
  }
  async rollback(machineId: string) {
    const { api, plan } = this

    await this.act(machineId, 'stop')
    const snapshotSeq = await this.synced(machineId)
    const saved = await api.save(machineId, this.key('snapshot'), this.name)
    const target = {
      machineId,
      snapshotId: saved.id,
      snapshotSeq,
      allocation: this.token,
      tag: 'ngertiinProbe' as const,
      templateDigest: plan.templateDigest,
      workspace: plan.workspace,
      spec: plan.mode === 'pilot' ? PILOT_SIZE : FREE_SIZE,
    }

    this.record('checkpoint', { snapshotId: saved.id, snapshotSeq })
    // A 20 GiB checkpoint can still be pending after a minute, even on a synced disk.
    const deadline = Date.now() + 3 * MINUTE

    for (;;) {
      const current = (await api.snapshots()).find((s) => s.id === saved.id)

      if (current?.status === 'ready') break
      check(current && current.status !== 'failed' && Date.now() < deadline, 'snapshot_timeout')
      await wait(1500)
    }
    await this.act(machineId, 'start')
    await this.command(machineId, 'modify', `echo changed > ${marker}`)
    await this.act(machineId, 'stop')
    await this.synced(machineId)
    const restore = await restoreStoppedDisk(api, target, this.key('restore'))

    await this.finish(restore)
    const disk = await confirmRestoredDisk(api, target, restore.id)

    // Restore can reset the supplier's per-start limit to the workspace default.
    if (plan.mode === 'pilot' && disk.maxRunMinutes !== 15)
      await api.update(machineId, this.key('restore_limit'), { maxRunMinutes: 15 })
    const restored = await this.read(machineId)

    check(
      restored.state === 'stopped' &&
        restored.desiredState === 'stopped' &&
        restored.snapshot?.id === saved.id,
      'restore_unconfirmed',
    )
    await this.act(machineId, 'start')
    await this.command(machineId, 'verify_restore', keep)
  }
  async run(script: string) {
    const { plan, api } = this
    const size = await preflight(api, plan)
    const source =
      plan.mode === 'pilot'
        ? { snapshotId: plan.snapshot, maxRunMinutes: 15 }
        : { templateId: 'agent-browser', templateVersion: plan.templateVersion }
    const key = this.key('order')

    this.ordered = true
    const op = await api.create(key, {
      ...size,
      ...source,
      name: this.name,
      desiredState: 'stopped',
      archiveSeconds: 1500,
      deleteAfterSeconds: 1800,
      metadata: { ngertiinProbe: this.token },
      networkPolicy: this.sealed ? sealed : { outbound: 'restricted', allowDomains: [registry] },
    })
    const { machineId } = op

    this.machineId = machineId
    await this.finish(op)
    const cold = await this.read(machineId)

    check(cold.state === 'stopped' && cold.desiredState === 'stopped', 'unexpected_start')
    if (plan.mode === 'pilot') check(cold.snapshot?.id === plan.snapshot, 'unexpected_snapshot')
    else check(cold.template.version === plan.templateVersion, 'unexpected_version')
    await this.act(machineId, 'start')
    await this.tool(machineId, script)
    await this.act(machineId, 'suspend')
    check((await this.read(machineId)).state === 'suspended', 'read_woke_machine')
    await this.act(machineId, 'resume')
    await this.command(machineId, 'retained', keep)
    await this.rollback(machineId)
  }
  async cleanup() {
    const { api, plan } = this
    const found = (await api.list()).filter(
      (m) => m.orgId === plan.workspace && m.metadata?.ngertiinProbe === this.token,
    )
    const [vm] = found

    if (vm) {
      check(
        found.length === 1 && (!this.machineId || vm.id === this.machineId),
        'cleanup_ambiguous',
      )
      this.machineId = vm.id
      await this.finish(await api.act(vm.id, 'delete', this.key('cleanup_machine')))
    }
    const mid = this.machineId
    const owned = (await api.snapshots()).filter(
      (s) => s.name === this.name && s.sourceMachineId === mid && s.orgId === plan.workspace,
    )

    for (const s of owned) await api.removeSnapshot(s.id, this.key('cleanup_snapshot'))
    const left = (await api.list()).length
    const snapshots = (await api.snapshots()).filter(
      (s) => plan.mode !== 'pilot' || s.id !== plan.snapshot,
    ).length

    this.record('inventory', { machines: left, snapshots })
    check(!left && !snapshots, 'cleanup_pending')
    if (mid) {
      const usage = await api.usage(mid)

      this.record('usage', { usage: usage ?? null })
      if (usage)
        check(
          usage.computeUSD + usage.diskUSD + usage.egressUSD <= plan.maximumCents / 100,
          'budget_exceeded',
        )
    }
  }
}

export async function qualify(api: InstaBox, input: unknown, script: string, record: Log) {
  const plan = approval.parse(input)
  const trial = new Trial(api, plan, record)

  record('begin', { plan, token: trial.token })
  try {
    await trial.run(script)
  } finally {
    if (trial.ordered) await trial.cleanup()
  }
}
