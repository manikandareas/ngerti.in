import assert from 'node:assert/strict'
import test from 'node:test'

import { routineLabel, routineTime } from './triggerLabels.ts'

import type { AgentTrigger } from '../../../api/agent-trigger-types.ts'

const weekly: AgentTrigger = {
  id: 'friday',
  name: 'Summary',
  userId: 'owner',
  triggerType: 'cron',
  enabled: true,
  createdAt: '',
  updatedAt: '',
  messageTemplate: '',
  cronExpression: '0 16 * * 5',
  timeZone: 'Asia/Jakarta',
  scheduleDescription: 'Schedule: 0 16 * * 5 (Asia/Jakarta)',
}

test('the schedule and the next instant both use the configured zone', () => {
  assert.match(routineLabel(weekly), /Friday.*16:00 WIB/)
  assert.match(routineTime(weekly, '2027-01-01T09:00:00Z'), /16:00 WIB/)
  assert.doesNotMatch(routineLabel({ ...weekly, cronExpression: '0 8 2 * *' }), /\*/)
})
