import { useState } from 'react'

import { t } from '../i18n'
import { Heading, Panorama } from '../views/onboarding/Artwork'

import { InvitationList } from './InvitationList'
import { Modal } from './Modal'
import { Button } from './ui/button'
import { toast } from './ui/toast'

import type { TeamInvitation } from '../types'

export type JoinedTeamRef = { id: string; name: string }

type TakeoverProps = {
  invitations: TeamInvitation[]
  /** Accept the invitation; resolves the joined team's id. */
  onAcceptInvitation: (invitationId: string) => Promise<string>
  onRejectInvitation: (invitationId: string) => Promise<void>
  /** Dismiss without finishing ("Later"). Accepted teams stay joined. */
  onClose: () => void
  /** Finish after joining: open the first joined team. */
  onContinue: (teamId: string) => void
}

/**
 * Modal takeover shown to signed-in users when pending invitations arrive —
 * the same card list as onboarding's workspace step in immediate mode, minus
 * the intro reel and setup steps. Mounted only while open; it snapshots the
 * invitation list so accepted cards stay visible as "Joined" instead of
 * vanishing when the parent's pending list refreshes.
 */
export function TeamInvitationsTakeover({
  invitations: initialInvitations,
  onAcceptInvitation,
  onRejectInvitation,
  onClose,
  onContinue,
}: TakeoverProps) {
  const [invitations, setInvitations] = useState(initialInvitations)
  const [joinedTeams, setJoinedTeams] = useState<JoinedTeamRef[]>([])
  const [actingId, setActingId] = useState<string | null>(null)

  async function accept(invitationId: string) {
    if (actingId !== null) return
    const invitation = invitations.find((item) => item.id === invitationId)

    setActingId(invitationId)
    try {
      const teamId = await onAcceptInvitation(invitationId)

      setJoinedTeams((prev) =>
        prev.some((team) => team.id === teamId)
          ? prev
          : [...prev, { id: teamId, name: invitation?.team?.name ?? t('Your workspace') }],
      )
    } catch (e) {
      toast.apiError(t('Could not accept invitation'), e)
    } finally {
      setActingId(null)
    }
  }

  async function reject(invitationId: string) {
    if (actingId !== null) return
    setActingId(invitationId)
    try {
      await onRejectInvitation(invitationId)
      setInvitations((prev) => prev.filter((item) => item.id !== invitationId))
    } catch (e) {
      toast.apiError(t('Could not reject invitation'), e)
    } finally {
      setActingId(null)
    }
  }

  const joinedTeamIds = new Set(joinedTeams.map((team) => team.id))
  const allHandled =
    invitations.length === 0 ||
    invitations.every((invitation) => joinedTeamIds.has(invitation.teamId))

  const first = joinedTeams.at(0)
  let message = t('Choose which teams to join. You can decide later.')

  if (!invitations.length) message = t('No pending invitations.')
  else if (allHandled) message = t('You’re all caught up. Open your workspace to get started.')

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Team invitations')}
      titleHidden
      headerCompact
      headerDivider={false}
      focusFirstControl={false}
      width={516}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-4">
          <Button variant="ghost" onClick={onClose}>
            {t('Later')}
          </Button>
          {first && (
            <Button
              className="min-w-0"
              disabled={actingId !== null}
              onClick={() => onContinue(first.id)}
            >
              <span className="truncate">{t('Open {name}', { name: first.name })}</span>
            </Button>
          )}
        </div>
      }
    >
      <div className="px-5 pb-5 pt-5">
        <Panorama scene="invite" />
        <div className="my-5">
          <Heading title={t('Team invitations')} />
          <p className="mt-2 text-[14.5px] leading-relaxed text-secondary">{message}</p>
        </div>
        <div className="onb-invites space-y-2">
          <InvitationList
            invitations={invitations}
            joinedTeamIds={joinedTeamIds}
            actingInvitationId={actingId}
            onAcceptInvitation={(id) => void accept(id)}
            onRejectInvitation={(id) => void reject(id)}
            variant="modal"
          />
        </div>
      </div>
    </Modal>
  )
}
