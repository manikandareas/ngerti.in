import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import {
  createWorkspacePull,
  inspectWorkspacePull,
  linkWorkspacePull,
  lookupWorkspacePulls,
  reconcileWorkspacePull,
  settleWorkspacePull,
  workspacePullContext,
  workspaceBindingQueryKey,
} from '../../../lib/projectWorkspace'
import { applyChange } from '../../channels/agentChanges'
import { toast } from '../../ui/toast'

import type {
  PullCreate,
  PullItem,
  PullLookup,
  PullNumber,
  PullReview,
  PullSelection,
} from '../../../lib/projectWorkspace'

export function useWorkspacePullRequests({
  teamId,
  sessionId,
  binding,
  repository,
  onOpenLink,
}: {
  teamId: string
  sessionId: string
  binding: import('../../../lib/projectWorkspace').WorkspaceBinding
  repository?: string
  onOpenLink: (url: string) => void
}) {
  const client = useQueryClient()
  const baseKey = workspaceBindingQueryKey(teamId, sessionId, binding)
  const context = useQuery({
    queryKey: [...baseKey, 'pulls', repository],
    queryFn: () => workspacePullContext(teamId, sessionId, repository),
    retry: false,
    staleTime: 5_000,
  })
  const [headRemote, setHeadRemote] = useState(''),
    [baseRemote, setBaseRemote] = useState(''),
    [installation, setInstallation] = useState(0)
  const [lookup, setLookup] = useState<PullLookup | null>(null),
    [review, setReview] = useState<PullReview | null>(null)
  const [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [base, setBase] = useState(''),
    [draft, setDraft] = useState(true)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [confirm, setConfirm] = useState<PullCreate | null>(null),
    [pending, setPending] = useState<PullCreate | null>(null)
  const local = context.data
  const pushRemotes = local?.remotes.filter((row) => row.push) ?? []
  const baseRemotes = local?.remotes.filter((row) => row.fetch) ?? []
  const head = pushRemotes.find((row) => row.name === headRemote) ?? pushRemotes[0]
  const destination =
    baseRemotes.find((row) => row.name === baseRemote) ??
    baseRemotes.find((row) => row.name === head?.name) ??
    baseRemotes[0]
  const connection =
    local?.installations.find((row) => row.id === installation) ?? local?.installations[0]
  const input: PullSelection | undefined =
    head && destination && connection
      ? {
          repository,
          headRemote: head.name,
          baseRemote: destination.name,
          installationId: connection.id,
        }
      : undefined
  const reset = () => {
    setLookup(null)
    setReview(null)
    setBase('')
    setError('')
  }
  const refresh = async () => {
    reset()
    await context.refetch()
  }
  const load = async () => {
    if (!input) return
    setBusy(true)
    setError('')
    setReview(null)
    try {
      const result = await lookupWorkspacePulls(teamId, sessionId, input)

      setLookup(result)
      setBase(result.defaultBranch)
    } catch (err) {
      setLookup(null)
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const numberInput = (pull: PullItem): PullNumber | undefined =>
    input && lookup ? { ...input, expected: lookup.target, number: pull.number } : undefined
  const invalidate = () => {
    applyChange(client, { teamId, sessionId })
    void client.invalidateQueries({ queryKey: baseKey })
  }
  const inspect = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload) return
    setBusy(true)
    setError('')
    try {
      setReview(await inspectWorkspacePull(teamId, sessionId, payload))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const updatePull = (pull: PullItem, resourceId?: string) =>
    setLookup((prev) =>
      prev
        ? {
            ...prev,
            pulls: [
              { ...pull, linkedResourceId: resourceId ?? pull.linkedResourceId },
              ...prev.pulls.filter((row) => row.number !== pull.number),
            ],
          }
        : prev,
    )
  const link = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload) return
    setBusy(true)
    setError('')
    try {
      const result = await linkWorkspacePull(teamId, sessionId, payload)

      updatePull(result.pull, result.resource.id)
      setReview((prev) =>
        prev?.number === pull.number ? { ...prev, linkedResourceId: result.resource.id } : prev,
      )
      toast.success(t('Pull request linked'))
      invalidate()
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const showResult = (result: Awaited<ReturnType<typeof createWorkspacePull>>) => {
    setPending(null)
    invalidate()
    setReview(null)
    if (result.linkPending) {
      setError(
        t(
          'GitHub confirmed the pull request, but the Task link is pending. Check the operation receipt.',
        ),
      )

      return
    }
    // A historical receipt may refer to another checkout; refresh before showing it in this list.
    reset()
    toast.success(
      result.confirmation === 'created' ? t('Pull request created') : t('Pull request confirmed'),
    )
    if (result.headChanged)
      setError(
        t(
          'GitHub reports a different head commit than the one previewed. Review the pull request.',
        ),
      )
  }
  const create = async (payload: PullCreate) => {
    setBusy(true)
    setError('')
    setPending(payload)
    try {
      showResult(await createWorkspacePull(teamId, sessionId, payload))
    } catch (err) {
      const info = atlasErrorInfo(err)

      setError(info.message)
      if (
        [
          'project_pr_failed',
          'project_pr_reconcile_required',
          'project_pr_target_changed',
          'project_pr_not_pushed',
          'project_pr_base_invalid',
          'credential_not_selected',
          'project_pr_base_unavailable',
          'project_checkout_busy',
          'task_busy',
        ].includes(info.code ?? '')
      )
        setPending(null)
      void context.refetch()
    } finally {
      setBusy(false)
    }
  }
  const reconcile = async (operationId: string) => {
    setBusy(true)
    setError('')
    try {
      showResult(await reconcileWorkspacePull(teamId, sessionId, operationId))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
      void context.refetch()
    } finally {
      setBusy(false)
    }
  }
  const settle = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload || !pull.linkedResourceId) return
    setBusy(true)
    setError('')
    try {
      await settleWorkspacePull(teamId, sessionId, {
        ...payload,
        resourceId: pull.linkedResourceId,
      })
      toast.success(t('Task settled'))
      invalidate()
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const canCreate =
    lookup !== null &&
    lookup.pushed &&
    lookup.baseWritable &&
    Boolean(base.trim()) &&
    Boolean(title.trim()) &&
    !(
      lookup.target.headRepositoryId === lookup.target.baseRepositoryId &&
      base.trim() === lookup.target.head
    )

  return {
    onOpenLink,
    context,
    setHeadRemote,
    setBaseRemote,
    setInstallation,
    lookup,
    review,
    title,
    setTitle,
    description,
    setDescription,
    base,
    setBase,
    draft,
    setDraft,
    busy,
    error,
    confirm,
    setConfirm,
    pending,
    local,
    pushRemotes,
    baseRemotes,
    head,
    destination,
    connection,
    input,
    reset,
    refresh,
    load,
    inspect,
    link,
    create,
    reconcile,
    settle,
    canCreate,
  }
}

export type WorkspacePullRequestsModel = ReturnType<typeof useWorkspacePullRequests>
