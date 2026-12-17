import { File, Image as ImageIcon, Pencil, ScrollText } from 'lucide-react'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { request, withQuery } from '../../../workspace-request'
import { queryKeys } from '../../../lib/query/keys'
import { usesWorkspaceClient } from '../../../workspace-client'
import { Button } from '../../ui/button'
import { api } from '../../../api'
import { Empty } from '../../secondary-sidebar/rows'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'
import { splitFileName } from './chatSummaryModel'
import { SummaryRow, SummarySection } from './ChatSummaryRows'
import type { OutputFile } from './chatSummaryModel'
import type { AgentConversation } from '../../../api/agent-types'

export function Skeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      {[88, 52, 140].map((height) => (
        <div
          key={height}
          style={{ height }}
          className="animate-pulse rounded-xl bg-state-selected motion-reduce:animate-none"
        />
      ))}
    </div>
  )
}

/** Files the agent handed over; a click saves one, as the card in the transcript does. */
export function OutputsSection({
  files,
  teamId,
  sessionId,
}: {
  files: OutputFile[]
  teamId: string
  sessionId: string
}) {
  async function download(file: OutputFile) {
    const { groupId, fileId, fileName } = file

    try {
      const saved = await api.fileTransferDownloadOne({
        teamId,
        sessionId,
        groupId,
        fileId,
        fileName,
      })

      if (saved.saved) toast.success(t('Saved'), fileName)
    } catch (error) {
      toast.apiError(t('Download failed'), error)
    }
  }

  return (
    <SummarySection title={t('Outputs')}>
      {files.map((file) => {
        const [name, extension] = splitFileName(file.fileName)

        return (
          <SummaryRow
            key={file.fileId}
            icon={file.image ? <ImageIcon className="size-3.5" /> : <File className="size-3.5" />}
            label={name}
            labelEnd={extension}
            title={t('Download {name}', { name: file.fileName })}
            onClick={() => void download(file)}
          />
        )
      })}
    </SummarySection>
  )
}

/** A Bot's standing instructions in full, which its transcript only shows clipped. */
export function BotInstructionsSection({
  conversation,
  teamId,
  inline,
}: {
  conversation?: AgentConversation
  teamId: string
  inline?: boolean
}) {
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const client = useQueryClient()

  if (!conversation?.avatar) return null
  const canEdit = conversation.isOwner === true && usesWorkspaceClient
  const text = conversation.instructions ?? ''
  const save = async () => {
    if (draft === undefined || saving || !canEdit) return
    setSaving(true)
    try {
      const { instructions } = await request<{ instructions: string }>(
        withQuery(
          `/agent/conversations/${encodeURIComponent(conversation.sessionId)}/bot-instructions`,
          { teamId },
        ),
        'PATCH',
        { instructions: draft },
      )
      const queryKey = queryKeys.agentSessions(teamId)

      await client.cancelQueries({ queryKey })
      client.setQueryData<AgentConversation[]>(queryKey, (rows) =>
        rows?.map((row) =>
          row.sessionId === conversation.sessionId ? { ...row, instructions } : row,
        ),
      )
      void client.invalidateQueries({ queryKey })
      setDraft(undefined)
    } catch (error) {
      toast.apiError(t('Could not save instructions'), error)
    } finally {
      setSaving(false)
    }
  }

  if (draft !== undefined)
    return (
      <div className="px-2">
        <textarea
          autoFocus
          rows={5}
          aria-label={t('Bot instructions')}
          maxLength={8000}
          disabled={saving}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              if (!saving) setDraft(undefined)
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              void save()
            }
          }}
          className="w-full resize-y rounded-2xl bg-transparent px-3 py-2.5 text-[13px] leading-5 text-main ring-1 ring-line-control outline-none focus:ring-line-active"
        />
        <div className="mt-1 flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(undefined)}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      </div>
    )
  if (inline)
    return canEdit ? (
      <button
        type="button"
        onClick={() => setDraft(text)}
        aria-label={t('Edit instructions')}
        className={`group relative rounded-xl bg-[rgba(var(--color-text-base),0.04)] px-4 py-3 text-left text-[13px] leading-5 hover:bg-state-hover ${text ? 'text-secondary' : 'text-tertiary'}`}
      >
        <span className="mb-1.5 block font-medium text-main">{t('Instructions')}</span>
        <span className="line-clamp-3 break-words">{text || t('Add instructions…')}</span>
        <Pencil className="absolute right-4 top-4 size-3 text-tertiary" />
      </button>
    ) : text ? (
      <p className="whitespace-pre-wrap break-words px-4 text-left text-[13px] text-secondary">
        {text}
      </p>
    ) : null

  return (
    <SummarySection title={t('Bot instructions')}>
      {text ? (
        <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words px-2 text-[13px] leading-5 text-main">
          {text}
        </p>
      ) : (
        <Empty compact icon={<ScrollText />} title={t('No instructions yet')} />
      )}
    </SummarySection>
  )
}
