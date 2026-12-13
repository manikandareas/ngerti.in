#!/usr/bin/env bun
// Give every existing unarchived Bot its proactive check-in Routine. New Bots
// get one when they are created. Idempotent: a Bot that already has one is
// left alone. Existing Bots have no known zone, so they use --time-zone
// (default UTC). Dry run unless --apply is passed.
//
//   bun scripts/backfill-proactive-routines.ts [--time-zone Asia/Jakarta] [--apply]

import { agentConversations } from '../src/lib/agent/db'
import { proactiveDedupeKey } from '../src/lib/agent/proactive'
import { ensureProactiveRoutine } from '../src/lib/agent/proactive-routine'
import { agentTriggers } from '../src/lib/agent/trigger-db'
import { isValidTimeZone } from '../src/lib/cron'
import { closeDb, connectDb } from '../src/lib/db'

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply')
  const zoneFlag = process.argv.indexOf('--time-zone')
  const timeZone = zoneFlag >= 0 ? process.argv[zoneFlag + 1] : 'UTC'

  if (!timeZone || !isValidTimeZone(timeZone)) throw new Error(`Invalid --time-zone ${String(timeZone)}`)

  await connectDb()
  try {
    const bots = await agentConversations()
      .find(
        { avatar: { $exists: true }, archivedAt: { $exists: false }, teamId: { $exists: true } },
        { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1 } },
      )
      .toArray()
    let created = 0
    let failed = 0

    for (const bot of bots) {
      if (bot.kind === 'channel' || !bot.teamId) continue
      if (await agentTriggers().findOne({ dedupeKey: proactiveDedupeKey(bot.sessionId) })) continue
      if (!apply) {
        created++
        continue
      }
      const row = await ensureProactiveRoutine({
        userId: bot.userId,
        teamId: bot.teamId,
        sessionId: bot.sessionId,
        timeZone,
      })

      if (row) created++
      else failed++
    }
    console.log(
      `${apply ? 'Created' : 'Would create'} ${String(created)} proactive Routines (${timeZone})` +
        (failed ? `, ${String(failed)} failed (see agent.proactive.ensure_failed)` : ''),
    )
  } finally {
    await closeDb()
  }
}

await main()
// Modules createTrigger loads keep timers alive; the work is done.
process.exit(0)
