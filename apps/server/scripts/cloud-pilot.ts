// Invoked by deploy/cloud/verify.sh --computer only. All clocks and rows here
// belong to its disposable replica set. Never point this at a running workspace.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { strFromU8, unzipSync } from 'fflate'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { cloudStore } from '@/lib/billing/records'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { account, client } from '@/lib/cloud-compute/fixture.test-support'
import { maintainLeases } from '@/lib/cloud-compute/inventory'
import { operations } from '@/lib/cloud-compute/store'
import { stepFleet } from '@/lib/cloud-compute/worker'
import { closeDb } from '@/lib/db'
import { checkLedger } from '@/lib/metering/recovery'

import { checkEdge, origin, startLinuxPilot, uploads } from './cloud-pilot-linux'
import { ReportModel } from './cloud-pilot-model'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Member } from '@/lib/billing/records'

type Pilot = Awaited<ReturnType<typeof startLinuxPilot>>
type Client = Awaited<ReturnType<typeof client>>

async function sales(owner: Client, teamId: string) {
  const text = 'item,amount\nApples,23\nTea,24\n'
  const transfer = `/teams/${teamId}/file-transfers`
  const files = await owner(transfer, {
    direction: 'upload',
    files: [{ fileName: 'sales.csv', size: text.length, contentType: 'text/csv' }],
  })
  const {
    groupId,
    files: [item],
  } = z
    .object({ groupId: z.string(), files: z.array(z.object({ uploadUrl: z.string() })) })
    .parse(await files.json())

  assert(item && new URL(item.uploadUrl).origin === uploads)
  const stored = await fetch(item.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/csv' },
    body: text,
    redirect: 'error',
  })

  assert.equal(stored.status, 200)
  const complete = await owner(`${transfer}/${groupId}/finalize`, {})

  z.object({ status: z.literal('ready') }).parse(await complete.json())

  return groupId
}

async function scheduled(member: Member, sessionId: string) {
  const now = new Date()
  const trigger: AgentTrigger = {
    _id: new ObjectId(),
    ...member,
    name: 'Report',
    targetSessionId: sessionId,
    messageTemplate: 'Check revision.txt and save a private copy to download.',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    enabled: true,
    createdAt: now,
    updatedAt: now,
  }
  const occurrence = { runKind: 'scheduled' as const, fireId: randomUUID() }

  await agentTriggers().insertOne(trigger)
  await fireTrigger(trigger, undefined, occurrence)
  await fireTrigger(trigger, undefined, occurrence)
  assert.equal(await operations().countDocuments({ ...member, source: 'routine' }), 1)
}

async function finishTurn(pilot: Pilot, member: Member, generation: number) {
  const deadline = Date.now() + 90_000

  while (Date.now() < deadline) {
    await stepFleet(pilot.fleet)
    await maintainLeases(pilot.fleet)
    const op = await operations().findOne(member, { sort: { createdAt: -1 } })

    assert(
      op && !['failed', 'canceled', 'reconciling'].includes(op.state),
      'The managed send stopped',
    )
    if (op.state === 'completed') {
      const row = await cloudStore().allocations.findOne({ ...member, live: true })

      assert(row?.state === 'ready' && row.generation === generation && row.idleUntil)
      const remaining = row.idleUntil.getTime() - Date.now()
      const expected = op.source === 'routine' ? 120_000 : 900_000

      assert(remaining <= expected && remaining > expected - 15_000, 'Unexpected idle window')

      return row
    }
    await Bun.sleep(500)
  }
  throw new Error('Computer did not finish within 90 seconds')
}

async function download(owner: Client, others: Client[], path: string, value: string) {
  const data = await owner(path)
  const { files } = z
    .object({ files: z.array(z.object({ downloadUrl: z.string() })) })
    .parse(await data.json())
  const ticket = files[0]?.downloadUrl

  assert(ticket && ticket.startsWith(`${origin}/_workspace/`))
  const link = ticket.slice(`${origin}/_workspace`.length)

  for (const other of others) {
    assert([403, 404].includes((await other(path)).status))
    assert([403, 404].includes((await other(link)).status))
  }

  return async () => {
    const response = await owner(link)

    assert.equal(response.status, 200)
    assert.equal((await response.text()).trim(), value)
  }
}

async function archive(owner: Client, scope: object, name: string, value: string) {
  const result = await owner('exports', scope)
  const { id } = z.object({ id: z.string() }).parse(await result.json())
  const zip = await owner(`exports/${id}/download`)
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
  const bytes = files[name]

  assert(bytes, `Expected report was omitted from ${name}`)
  assert.equal(strFromU8(bytes).trim(), value)
}

async function prepareChief(pilot: Pilot) {
  await checkEdge()
  await startFixture()
  const { member, managedOffer, contactId } = await account()
  const { teamId, userId } = member
  const owner = await client(userId, teamId)
  const outside = (await account()).member
  const others = [await client(contactId, teamId), await client(outside.userId, outside.teamId)]
  const query = `?teamId=${teamId}`
  const settings = async () => (await owner(`/agent/proactive${query}`)).json()
  const before = z.object({ chiefRevision: z.number() }).parse(await settings())
  const intro = await owner(`/agent/proactive/introduction${query}`, {
    managedOffer,
    expectedChiefRevision: before.chiefRevision,
  })

  assert.equal(intro.status, 200)
  const {
    chiefBotId,
    dmChannelId,
    managedOffer: selection,
  } = z
    .object({
      chiefBotId: z.string(),
      dmChannelId: z.string(),
      managedOffer: z.object({ selectionId: z.string() }),
    })
    .parse(await settings())
  const channel = `/agent/conversations/${dmChannelId}`
  const model = new ReportModel(teamId, dmChannelId)
  const upload = await sales(owner, teamId)

  pilot.useModel(model)
  assert.equal(await operations().countDocuments(member), 0)

  return {
    member,
    teamId,
    owner,
    others,
    query,
    chiefBotId,
    dmChannelId,
    selection,
    channel,
    model,
    upload,
  }
}

async function reportGeneration(
  allocationId: string,
  generation: number,
  turnMs: number,
  peakBytes: number | null,
) {
  const clock = await cloudStore().intervals.findOne({ allocationId, generation })

  assert(clock?.readyAt && clock.stoppedAt && !clock.open, 'Missing completed Computer clock')
  assert(clock.readyAt >= clock.requestedAt && clock.stoppedAt >= clock.readyAt)
  console.log(
    JSON.stringify({
      event: 'cloud.pilot.local_generation',
      generation,
      requestToReadyMs: clock.readyAt.getTime() - clock.requestedAt.getTime(),
      turnMs,
      peakBytes,
      simulatedCustomerSeconds: clock.customerSeconds,
    }),
  )
}

async function exercise(pilot: Pilot) {
  const {
    member,
    teamId,
    owner,
    others,
    query,
    chiefBotId,
    dmChannelId,
    selection,
    channel,
    model,
    upload,
  } = await prepareChief(pilot)

  for (const phase of [0, 1, 2] as const) {
    const { file, text, value } = model.begin(phase)
    const start = performance.now()

    if (phase === 2) await scheduled(member, chiefBotId)
    else {
      const message =
        phase === 0
          ? {
              text: 'Calculate revenue from the uploaded sales table. Send me the report.',
              managedSelectionId: selection.selectionId,
              upload,
            }
          : { text: 'Add the label Revised to the report from disk and send the new file.' }
      const result = await owner(`${channel}/channel-messages${query}`, {
        id: randomUUID(),
        ...message,
      })

      assert.equal(result.status, 202)
    }
    const row = await finishTurn(pilot, member, phase + 1)
    const turnMs = Math.round(performance.now() - start)

    assert(model.complete && model.group, 'Incomplete model and tool round trip')
    const messages = await agentMessages()
      .find({ sessionId: dmChannelId })
      .sort({ index: 1 })
      .toArray()

    assert.equal(messages.length, phase === 0 ? 2 : 4)
    if (phase !== 2) {
      const last = JSON.stringify(messages.at(-1))

      assert(
        last.includes(text) && last.includes(model.group),
        'Missing private reply or attachment',
      )
    }
    const path =
      phase === 2
        ? `/agent-sessions/${chiefBotId}/teams/${teamId}/file-transfers/${model.group}/download`
        : `${channel}/attachments/${model.group}${query}`
    const read = await download(owner, others, path, value)

    await read()
    await archive(
      owner,
      { scope: 'private_workspace', computerId: row._id, generation: row.generation },
      `workspace/${file}`,
      value,
    )
    const peakBytes = await pilot.peakBytes()
    const expired = new Date(Date.now() - 1)

    await cloudStore().allocations.updateOne(
      { _id: row._id },
      { $set: { idleUntil: expired, interactiveUntil: expired } },
    )
    for (let i = 0; i < 4; i++) await stepFleet(pilot.fleet)
    await pilot.stop()
    await read()
    await archive(owner, { scope: 'private_conversations' }, `files/${file}`, value)
    assert.equal((await cloudStore().allocations.findOne({ _id: row._id }))?.state, 'paused')
    await reportGeneration(row._id, row.generation, turnMs, peakBytes)
    console.log(
      `Verified ${file} in generation ${row.generation}, including offline download and private ZIPs`,
    )
  }
  assert.equal(pilot.actions.filter((a) => a === 'create').length, 1)
  assert.equal(pilot.actions.filter((a) => a === 'resume').length, 2)
  assert.equal(pilot.actions.filter((a) => a === 'suspend').length, 3)
  assert(pilot.staleJoins() >= 2, 'The old device identities were not rejected on rejoin')
  await checkLedger()
  console.log('Local Linux exercise complete. Machine control and model responses were simulated.')
}

const pilot = await startLinuxPilot()

try {
  await exercise(pilot)
} finally {
  await pilot.close()
  await closeDb()
}
