import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { AgentMessageRow } from '../agent/AgentMessageRow'
import { DecisionTitle } from '../agent/panel/DecisionTitle'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import type { ChannelAgent } from '../../api'

type Permission = {
  kind: 'list' | 'post' | 'question' | 'profile' | 'action'
  text?: string
  attachments?: number
}

type Chat = {
  teamId: string
  channelId: string
  onOpenSession: (sessionId: string) => void
}

export function ChannelPermissionCard({
  teamId,
  channelId,
  agent,
  waitId,
  onOpenSession,
}: Chat & { agent: ChannelAgent; waitId: string }) {
  const client = useQueryClient()
  const path = withQuery(
    `/agent/conversations/${channelId}/agents/${agent.sessionId}/permissions/${waitId}`,
    { teamId },
  )
  const { data, isError } = useQuery({
    queryKey: [...queryKeys.channel(teamId, channelId), 'permission', agent.sessionId, waitId],
    queryFn: ({ signal }) => request<Permission | null>(path, 'GET', undefined, 10_000, signal),
    gcTime: 0,
  })
  const answer = useMutation({
    mutationFn: (decision: 'approved' | 'rejected') => request(path, 'POST', { decision }),
    onError: (error) => toast.apiError(t('Could not send your decision'), error),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) }),
  })

  if ((!data && !isError) || answer.isSuccess) return null
  const title = {
    list: t('Allow access to the list of Bots in this workspace?'),
    post: data?.attachments
      ? t('Share this message and its attachments here?')
      : t('Send this message here?'),
    question: t('Show this question in chat?'),
    profile: t('Save changes to {name}’s profile or instructions?', { name: agent.title }),
    action: t('Allow this action?'),
  }
  const review = !data || data.kind === 'action'

  return (
    <AgentMessageRow agent={agent} className="pr-6">
      <section
        className="chat-ask decision-folder gap-3 text-[13px] text-main"
        aria-busy={answer.isPending}
      >
        <div className="truncate text-[12.5px] font-semibold">{agent.title}</div>
        <DecisionTitle>
          {review ? t('Review this action before continuing') : title[data.kind]}
        </DecisionTitle>
        {data?.text && (
          <p className="whitespace-pre-wrap break-words text-secondary">{data.text}</p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={answer.isPending || !data}
            onClick={() => answer.mutate('rejected')}
          >
            {t('Deny')}
          </Button>
          {review ? (
            <Button size="sm" onClick={() => onOpenSession(agent.sessionId)}>
              {t('Review details')}
            </Button>
          ) : (
            <Button size="sm" disabled={answer.isPending} onClick={() => answer.mutate('approved')}>
              {t('Approve once')}
            </Button>
          )}
        </div>
      </section>
    </AgentMessageRow>
  )
}
