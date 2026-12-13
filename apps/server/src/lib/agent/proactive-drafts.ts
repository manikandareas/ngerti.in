import { MongoServerError } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { proactiveRoutineFilter } from './proactive'
import {
  address,
  body,
  createdDraftId,
  digest,
  extraRecipientsOrFiles,
  findDraft,
  text,
} from './proactive-draft-match'
import { proactiveSignals } from './proactive-signal-store'
import { occurrenceId } from './proactive-store'
import { agentTriggers } from './trigger-db'
import { verifiedTurn } from './verified-turn'

import type { Args, Execute } from './proactive-draft-match'
import type { HeartbeatScope } from './routine-heartbeat'

type Draft = HeartbeatScope & {
  _id: string
  streamId: string
  target: string
  fingerprint: string
  threadDigest?: string
  canMatch: boolean
  state: 'executing' | 'uncertain' | 'confirmed'
  startedAt: Date
  draftId?: string
}

export const proactiveDrafts = () => db().collection<Draft>('agent_proactive_drafts')
type DraftRequest = {
  scope: HeartbeatScope
  actorId: string
  streamId?: string
  turnKey?: string
  account: string
  args: Args
  execute: Execute
}

async function draftOccurrence(
  scope: HeartbeatScope,
  sourceStream: string,
  account: string,
  thread: string,
) {
  const { ownerId, teamId, sessionId } = scope
  const trigger = await agentTriggers().findOne({
    ...proactiveRoutineFilter(teamId, ownerId, sessionId),
    enabled: true,
    'heartbeatRun.streamId': sourceStream,
  })
  const run = trigger?.heartbeatRun

  if (!run) {
    const { workspaceGoals } = await import('./workspace-goal-context')
    const goal = await workspaceGoals().findOne({
      ...scope,
      startedBy: 'bot',
      state: 'active',
      'inFlight.streamId': sourceStream,
    })

    if (!goal) throw new AppError(403, 'draft_unavailable', 'The source has changed.')

    return occurrenceId(goal._id, goal.generation)
  }
  if (thread && run.signalIds?.length) {
    const signal = await proactiveSignals().findOne(
      {
        _id: { $in: run.signalIds },
        teamId,
        ownerId,
        botSessionId: sessionId,
        kind: 'email_received',
        topicKey: `email:${thread}`,
        'accountRef.accountId': account,
      },
      { sort: { createdAt: -1 }, projection: { _id: 1 } },
    )

    if (signal) return signal._id.toHexString()
  }

  return (
    run.occurrence ??
    occurrenceId(trigger._id.toHexString(), run.manual ? sourceStream : run.scheduledFor.getTime())
  )
}

async function claimDraft(entry: Draft) {
  const drafts = proactiveDrafts()
  // The partial unique index also serializes different checks of the same target.
  const unresolved = {
    target: entry.target,
    state: { $in: ['executing', 'uncertain'] as Draft['state'][] },
  }
  const previous = await drafts.findOne(unresolved)

  if (previous) return { saved: previous, claimed: false }
  try {
    await drafts.insertOne(entry)

    return { saved: entry, claimed: true }
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 11000)) throw error
  }
  const saved = (await drafts.findOne({ _id: entry._id })) ?? (await drafts.findOne(unresolved))

  if (!saved) throw new AppError(409, 'draft_unavailable', 'The draft could not be verified.')

  return { saved, claimed: false }
}

/** Commit the receipt and Routine warning together. A retry must never undo a confirmation. */
async function finishDraft(scope: HeartbeatScope, id: string, draftId?: string) {
  const drafts = proactiveDrafts()
  const filter = proactiveRoutineFilter(scope.teamId, scope.ownerId, scope.sessionId)

  await withTransaction(async (session) => {
    const updated = await drafts.updateOne(
      { _id: id, state: { $ne: 'confirmed' } },
      { $set: draftId ? { state: 'confirmed', draftId } : { state: 'uncertain' } },
      { session },
    )

    if (!updated.matchedCount) return
    if (!draftId)
      await agentTriggers().updateOne(filter, { $set: { draftReview: true } }, { session })
    else if (!(await drafts.findOne({ ...scope, state: 'uncertain' }, { session })))
      await agentTriggers().updateOne(filter, { $unset: { draftReview: '' } }, { session })
  })
}

/** Only persist identifiers and digests. No recipients, message bodies, provider responses or tokens. */
export async function executeDraft({
  scope,
  actorId,
  streamId,
  turnKey,
  account,
  args,
  execute,
}: DraftRequest) {
  const turn = await verifiedTurn(scope, streamId, actorId, turnKey)

  if (!turn || !account)
    throw new AppError(
      403,
      'draft_unavailable',
      'Verify the current turn and account before drafting.',
    )
  const slug = 'GMAIL_CREATE_EMAIL_DRAFT'

  if (turn.kind === 'ordinary') return execute(slug, args)

  const { ownerId, teamId, sessionId } = scope
  const sourceStream = turn.sourceStreamId
  const thread = text(args.thread_id)
  const occurrence = await draftOccurrence(scope, sourceStream, account, thread)
  const target = occurrenceId(
    teamId,
    ownerId,
    sessionId,
    account,
    thread || occurrenceId(address(args.recipient_email), text(args.subject)),
  )
  const _id = occurrenceId(target, occurrence)
  const drafts = proactiveDrafts()
  const fingerprint = digest(args.recipient_email, args.subject, args.body ?? args.message)
  const entry: Draft = {
    ...scope,
    _id,
    target,
    streamId: sourceStream,
    fingerprint,
    state: 'executing',
    startedAt: new Date(),
    canMatch:
      Boolean(address(args.recipient_email) && body(args.body ?? args.message)) &&
      !extraRecipientsOrFiles(args),
    ...(thread ? { threadDigest: occurrenceId(thread) } : {}),
  }
  const { saved, claimed } = await claimDraft(entry)
  const receipt = (id?: string) => {
    if (!id) throw new AppError(409, 'draft_unavailable', 'The draft could not be verified.')
    if (saved.fingerprint !== fingerprint || saved._id !== _id)
      throw new AppError(
        409,
        'draft_exists',
        'A previous draft exists for this conversation. Review it before making another draft.',
      )

    return { successful: true, data: { id, already_created: true }, error: null }
  }

  if (saved.state === 'confirmed') return receipt(saved.draftId)

  // Admission may have changed while this caller was waiting on a concurrent write.
  const run: Execute = async (tool, input) => {
    const current = await verifiedTurn(scope, streamId, actorId, turnKey)

    if (current?.kind !== 'proactive' || current.sourceStreamId !== sourceStream)
      throw new AppError(403, 'draft_unavailable', 'The source has changed.')

    return execute(tool, input)
  }

  if (claimed) {
    try {
      const result = await run(slug, args)
      const draftId = createdDraftId(result)

      if (draftId) {
        await finishDraft(scope, saved._id, draftId)

        return result
      }
    } catch (error) {
      if (
        error instanceof AppError &&
        ['connector_tool_mismatch', 'invalid_tool', 'draft_unavailable'].includes(error.code)
      ) {
        await drafts.deleteOne({ _id, state: 'executing' })
        throw error
      }
      // A dropped response is not evidence that creation failed.
    }
  }
  let found: string | undefined

  try {
    found = await findDraft(saved, run)
  } catch {
    // A failed lookup leaves the draft uncertain.
  }
  await finishDraft(scope, saved._id, found)
  const confirmed = await drafts.findOne({ _id: saved._id, state: 'confirmed' })

  if (confirmed) return receipt(confirmed.draftId)
  throw new AppError(
    409,
    'draft_uncertain',
    'The draft could not be verified. Do not recreate it. Check Gmail Drafts on the selected account.',
  )
}
