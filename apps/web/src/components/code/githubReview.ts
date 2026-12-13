import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { githubAction } from '../../lib/projectGithub'
import { workspaceQueryKey } from '../../lib/projectWorkspace'
import type { GithubAction, GithubWrite, LinkTarget, PrDetails } from '../../lib/projectGithub'

export type ReviewProps = LinkTarget & {
  teamId: string
  sessionId: string
  onLink: (url: string) => void
  attach: (text: string) => void
  onBack: () => void
}
export const area =
  'w-full resize-y rounded-md border border-line-control bg-surface p-2 text-xs text-main'
export const summary = 'cursor-pointer py-1.5 font-medium text-main'
export const copy = 'whitespace-pre-wrap break-words'
export const external = 'break-words text-left text-primary hover:underline'

export const names = {
  comment: t('Comment'),
  approve: t('Approve'),
  request_changes: t('Request changes'),
  reply: t('Reply'),
  retry: t('Retry failed jobs'),
  merge: t('Merge'),
  close: t('Close pull request'),
  update: t('Update branch'),
}

export function usePullAction({
  teamId,
  sessionId,
  resourceId,
  repository,
  pr,
  updating,
}: ReviewProps & { pr: PrDetails; updating: boolean }) {
  const client = useQueryClient()
  const key =
    'ngertiin.githubReview.' +
    JSON.stringify([teamId, sessionId, resourceId, pr.head, pr.baseCommit])
  const [reply, setReply] = useState<string>()
  const [text, setText] = useState(() => readAccountStorage(key) ?? '')
  const [confirm, setConfirm] = useState<GithubWrite>()
  const [message, setMessage] = useState('')
  const [uncertain, setUncertain] = useState(() => !!readAccountStorage(key + '.pending'))
  const change = (value: string) => {
    setText(value)
    writeAccountStorage(key, value)
  }
  const caps = pr.capabilities
  const enabled = pr.state === 'open' && !!pr.baseCommit && !uncertain && !updating
  const review = enabled && caps.review
  const prepare = (action: GithubAction) => {
    if (!enabled || !pr.baseCommit || readAccountStorage(key + '.pending')) {
      setUncertain(!!readAccountStorage(key + '.pending'))

      return
    }
    setConfirm({
      action,
      operationId: crypto.randomUUID(),
      resourceId,
      repository,
      head: pr.head,
      base: pr.base,
      baseCommit: pr.baseCommit,
    })
  }
  const submit = async (body: GithubWrite) => {
    const pending = key + '.pending'

    if (readAccountStorage(pending))
      throw new Error(t('Check the previous action on GitHub before continuing.'))
    writeAccountStorage(pending, body.operationId)
    if (readAccountStorage(pending) !== body.operationId)
      throw new Error(t('Unable to save this action locally.'))
    setMessage('')
    try {
      await githubAction(teamId, sessionId, body)
      if ('text' in body.action) {
        change('')
        setReply(undefined)
      }
      setMessage(t('GitHub confirmed the action.'))
    } catch (error) {
      const info = atlasErrorInfo(error)

      if (!info.code || info.code === 'project_github_unknown') {
        setUncertain(true)
        setMessage(info.message)

        return
      }
      setMessage(info.message)
    }
    writeAccountStorage(pending, '')
    void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
  }
  const waiting = pr.threads?.threads.filter((row) => !row.isResolved)
  const target = waiting?.find((row) => row.comments[0]?.id === reply && !row.isOutdated)

  return {
    key,
    reply,
    setReply,
    text,
    confirm,
    setConfirm,
    message,
    uncertain,
    setUncertain,
    change,
    caps,
    enabled,
    review,
    prepare,
    submit,
    waiting,
    target,
  }
}
