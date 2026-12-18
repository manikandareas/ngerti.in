import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { api, parseAtlasError } from '../api'
import { ContextMenu } from '../components/ContextMenu'
import { PageHeader } from '../components/PageHeader'
import { Table } from '../components/Table'
import { SearchBox } from '../components/Toolbar'
import { Button } from '../components/ui/button'
import { Select, filterTriggerClass } from '../components/ui/decision-select'
import { useReportLoading } from '../components/useReportLoading'
import { useToolbarSlot } from '../hooks/useToolbarControls'
import { useToolbarPrimaryAction } from '../hooks/useToolbarPrimaryAction'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'

import { InviteMemberModal } from './members/InviteMemberModal'
import { buildMemberColumns } from './members/memberColumns'
import { applyFilter, INVITE_ROLES, roleLabel } from './members/memberRows'
import { useMemberActions } from './members/useMemberActions'
import { useResetOnKey } from './useResetOnKey'

import type { AtlasTeam, TeamInvitation, TeamMember, TeamRole } from '../types'
import type { MemberRow } from './members/memberRows'

type Props = {
  team?: AtlasTeam
  teamId: string
  currentUserId: string
  /**
   * Filter driven by the shared toolbar. Omit it when there is no toolbar to
   * drive it — inside the Settings overlay the main shell is hidden, so the
   * view falls back to its own search box in the header.
   */
  filter?: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
}

export function TeamMembersView({
  team,
  teamId,
  currentUserId,
  filter,
  refreshKey,
  onCount,
  onLoading,
}: Props) {
  const [internalFilter, setInternalFilter] = useState('')
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invitations, setInvitations] = useState<TeamInvitation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  // Editor unless the inviter picks otherwise: what everyone joined as before.
  const [inviteRole, setInviteRole] = useState<TeamRole>('EDITOR')
  // Each invite starts at Editor again, so an Admin choice is never carried to the next person.
  const openInvite = () => {
    setInviteRole('EDITOR')
    setInviteOpen(true)
  }
  const [inviteSubmitting, setInviteSubmitting] = useState(false)
  const [menuState, setMenuState] = useState<{ row: MemberRow; x: number; y: number } | null>(null)
  const [actingRowKey, setActingRowKey] = useState<string | null>(null)

  useReportLoading(loading, onLoading)

  useResetOnKey(`${teamId}|${String(refreshKey)}`, () => {
    setLoading(true)
    setError(null)
  })

  useEffect(() => {
    let cancelled = false

    Promise.all([api.atlasListTeamMembers(teamId), api.atlasListTeamInvitations(teamId)])
      .then(([memberItems, invitationItems]) => {
        if (cancelled) return
        setMembers(memberItems)
        setInvitations(invitationItems)
        setLoading(false)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setError(parseAtlasError(e).message)
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [teamId, refreshKey])

  const rows = useMemo<MemberRow[]>(() => {
    const memberRows = members.map<MemberRow>((member) => ({ kind: 'member', member }))
    const memberEmails = new Set(members.map((member) => member.email.toLowerCase()))
    const invitationRows = invitations
      .filter((invitation) => !invitation.acceptedAt && !invitation.rejectedAt)
      .filter((invitation) => !memberEmails.has(invitation.inviteeEmail.toLowerCase()))
      .map<MemberRow>((invitation) => ({ kind: 'invitation', invitation }))

    return [...memberRows, ...invitationRows]
  }, [members, invitations])

  const effectiveFilter = filter ?? internalFilter
  const [role, setRole] = useState('')
  const filtered = useMemo(() => {
    const matches = applyFilter(rows, effectiveFilter)
    if (!role) return matches
    return matches.filter((row) =>
      role === 'pending'
        ? row.kind === 'invitation'
        : (row.kind === 'member' ? row.member.role : (row.invitation.role ?? 'EDITOR')) === role,
    )
  }, [rows, effectiveFilter, role])
  const currentMember = useMemo(
    () => members.find((member) => member.id === currentUserId),
    [currentUserId, members],
  )
  const canManageMembers = currentMember?.role === 'ADMINISTRATOR'

  // Two hosts for this view:
  //   • the workspace shell (a `filter` prop is passed) — the title/subtitle and
  //     search now live in the shared toolbar, so we drop the PageHeader and
  //     publish "Invite" as the toolbar's primary action;
  //   • the Settings overlay (`filter === undefined`, no toolbar) — keep the
  //     PageHeader with its own search box and inline Invite button.
  const inWorkspaceShell = filter !== undefined
  const { isActive } = useWorkspaceTab()
  const controls = useToolbarSlot('left', isActive && inWorkspaceShell)

  useToolbarPrimaryAction(
    inWorkspaceShell && isActive && canManageMembers ? t('Invite') : null,
    openInvite,
  )

  useEffect(() => {
    onCount?.(filtered.length)
  }, [filtered.length, onCount])

  const { submitInvite, buildRowMenu } = useMemberActions({
    teamId,
    currentUserId,
    inviteEmail,
    inviteRole,
    inviteSubmitting,
    setInviteOpen,
    setInviteEmail,
    setInviteSubmitting,
    setMembers,
    setInvitations,
    actingRowKey,
    setActingRowKey,
  })

  return (
    <div className="flex h-full min-h-0 flex-col">
      {controls &&
        createPortal(
          <Select
            label={t('Role')}
            value={role || 'all'}
            onValueChange={(value) => setRole(value === 'all' ? '' : value)}
            options={['all', ...INVITE_ROLES, 'pending']}
            optionLabel={(value) =>
              value === 'all'
                ? t('Role') + ' · ' + t('All')
                : value === 'pending'
                  ? t('Pending')
                  : roleLabel(value as TeamRole)
            }
            triggerClassName={filterTriggerClass}
          />,
          controls,
        )}
      {!inWorkspaceShell && (
        // Settings overlay has no toolbar; mirror the workspace's two rows — a
        // titled header, then a controls row (search left, Invite right).
        <>
          <PageHeader
            title={t('Members')}
            subtitle={t('Invite teammates and review workspace access')}
          />
          <div className="flex h-[42px] flex-shrink-0 items-center gap-2 border-b border-line-control/60 px-6">
            <SearchBox
              filter={internalFilter}
              onFilterChange={setInternalFilter}
              count={filtered.length}
            />
            <div className="flex-1" />
            {canManageMembers && (
              <Button size="sm" type="button" onClick={openInvite}>
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                {t('Invite')}
              </Button>
            )}
          </div>
        </>
      )}
      {error ? (
        <div className="p-8 text-error text-[13px]">{error}</div>
      ) : (
        <>
          <Table<MemberRow>
            loading={loading}
            rows={filtered}
            rowKey={(row) =>
              row.kind === 'member' ? row.member.id : `invitation:${row.invitation.id}`
            }
            storageKey="team.members"
            defaultSort={{ key: 'name', dir: 'asc' }}
            empty={role || effectiveFilter ? t('No matches') : t('No members')}
            onRowContextMenu={
              canManageMembers
                ? (row, e) => {
                    setMenuState({ row, x: e.clientX, y: e.clientY })
                  }
                : undefined
            }
            columns={buildMemberColumns(currentUserId)}
          />
          {menuState && (
            <ContextMenu
              x={menuState.x}
              y={menuState.y}
              items={buildRowMenu(menuState.row)}
              onClose={() => setMenuState(null)}
            />
          )}
        </>
      )}

      <InviteMemberModal
        team={team}
        open={inviteOpen}
        submitting={inviteSubmitting}
        email={inviteEmail}
        onEmailChange={setInviteEmail}
        role={inviteRole}
        onRoleChange={setInviteRole}
        onClose={() => setInviteOpen(false)}
        onSubmit={(e) => void submitInvite(e)}
      />
    </div>
  )
}
