import { agentConversations } from '@/lib/agent/db'

import {
  composioAccounts,
  mailSignalsEnabled,
  PERSONAL_PROVIDER,
  receivingBot,
  selects,
} from './proactive-mail'

import type { Toolkit } from './proactive-mail'

/** Owner-facing coverage only. Never expose account identifiers or another member's Bot. */
export async function botMonitoring(teamId: string, userId: string, sessionId: string) {
  const bot = await agentConversations().findOne({
    teamId,
    userId,
    sessionId,
    archivedAt: { $exists: false },
  })

  if (!bot?.avatar) return
  const accounts = (await composioAccounts({ teamId })).filter(
    (account) => account.userId === userId || (account.scope === 'team' && selects(bot, account)),
  )
  const status = async (toolkit: Toolkit) => {
    const connected = accounts.filter(
      (account) => account.provider === toolkit || account.provider === PERSONAL_PROVIDER[toolkit],
    )

    if (!connected.length) return
    const selected = connected.filter((account) => selects(bot, account))

    if (!selected.length) return 'not_selected'
    if (!mailSignalsEnabled()) return 'unavailable'
    let assigned = false
    let settingUp = false

    for (const account of selected) {
      const receiver = await receivingBot(account, false)

      if (!receiver) continue
      if (receiver.bot.sessionId === sessionId) {
        if (toolkit !== 'gmail' || account.mailTriggerId) return 'active'
        settingUp = true
      } else assigned = true
    }
    if (settingUp) return 'connecting'

    return assigned ? 'elsewhere' : 'unassigned'
  }

  return { gmail: await status('gmail'), calendar: await status('googlecalendar') }
}
