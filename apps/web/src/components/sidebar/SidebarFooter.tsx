import { ArrowDown, ChevronUp, Loader2, LogOut, Monitor, Settings, SlidersHorizontal, Users } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { waitingAccounts } from '../../app/accounts'
import { signOutLocally } from '../../app/signOutLocally'
import { t } from '../../i18n'
import { Avatar } from '../Avatar'
import { Kbd } from '../ui/kbd'
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator, MenuTrigger } from '../ui/menu'
import { StatusDot } from '../ui/status-dot'
import { toast } from '../ui/toast'
import { renderWorkspaceMenuOptions } from '../WorkspaceMenuOptions'

import { SidebarAccountItems } from './account-items'
import { SidebarInvitations } from './parts'
import { useSidebarHelp } from './useSidebarHelp'

import type { SidebarProps } from './types'
import type { AccountSummary } from '../../types'
import type { BreadcrumbSegment } from '../Toolbar'

export type TeamSwitcherActions = {
  onOpenComputers?: () => void
  onOpenSettings?: () => void
  onOpenMyPreferences?: () => void
  onCreateTeam?: () => void
}

type Props = TeamSwitcherActions & {
  teamSegment?: BreadcrumbSegment
  /** Teams are still loading: the org line pulses instead of saying "No team". */
  loading?: boolean
} & Pick<
    SidebarProps,
    | 'user'
    | 'onOpenUserSettings'
    | 'onLogout'
    | 'pendingInvitations'
    | 'onAcceptInvitation'
    | 'onRejectInvitation'
    | 'onOpenShortcutsHelp'
  >

const RING = 'ring-2 ring-[rgb(var(--color-surface-canvas))]'

/**
 * The sidebar's foot: you and your team as one badge (your face with the team
 * mark pinned to its corner). One menu holds the account, the teams to switch
 * to, the team's own pages, and what the help button used to.
 */
export function SidebarFooter({
  teamSegment,
  loading = false,
  onOpenComputers,
  onOpenSettings,
  onOpenMyPreferences,
  onCreateTeam,
  user,
  onOpenUserSettings,
  onLogout,
  pendingInvitations = [],
  onAcceptInvitation,
  onRejectInvitation,
  onOpenShortcutsHelp,
}: Props) {
  const [waiting, setWaiting] = useState<AccountSummary[]>([])
  const help = useSidebarHelp(onOpenShortcutsHelp)
  const name = user ? user.name || user.username || user.email : ''
  const teamLabel = teamSegment?.label ?? (loading ? '' : t('No team'))

  return (
    <div className="flex flex-shrink-0 items-center gap-1 px-2 pb-2.5 pt-1.5">
      <Menu
        onOpenChange={(open) => {
          if (!open) return
          teamSegment?.onExpand?.()
          help.markSeen()
          api
            .authListAccounts()
            .then((accounts) => setWaiting(waitingAccounts(accounts)))
            .catch(() => {})
        }}
      >
        <MenuTrigger
          aria-label={teamSegment ? `${teamSegment.label} · ${name}` : name}
          className="titlebar-no-drag flex h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left outline-none transition-colors hover:bg-[var(--sidebar-overlay-hover)] focus-visible:bg-[var(--sidebar-overlay-focus)] data-[popup-open]:bg-[var(--sidebar-overlay-active)]"
        >
          <span className="relative flex-shrink-0">
            <Avatar userId={user?.id} src={user?.avatarURL} name={name || '?'} size={32} className="rounded-full !shadow-none" />
            {teamSegment?.icon && (
              <span
                className={`absolute -bottom-1 -right-1.5 flex size-4 items-center justify-center overflow-hidden rounded-[5px] bg-surface-canvas ${RING} [&>*]:!size-4 [&_svg]:!size-4`}
              >
                {teamSegment.icon}
              </span>
            )}
            {help.update ? (
              <span
                aria-label={t('Update ready — version {version}', { version: help.update.version })}
                className={`update-notif-enter absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-action-primary text-inverse ${RING}`}
              >
                <ArrowDown className="size-2.5" strokeWidth={3} />
              </span>
            ) : (
              help.unread && (
                <StatusDot tone="unread" label={t("What's new")} className={`absolute -right-0.5 -top-0.5 ${RING}`} />
              )
            )}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            {teamLabel ? (
              <span className="block truncate text-[13.5px] font-medium text-primary">{teamLabel}</span>
            ) : (
              <span className="block h-3.5 w-24 animate-pulse rounded bg-state-selected" />
            )}
            <span className="block truncate text-[11.5px] text-tertiary">{name}</span>
          </span>
          {teamSegment?.loading ? (
            <Loader2 className="size-3.5 flex-shrink-0 animate-spin text-tertiary" />
          ) : (
            <ChevronUp className="size-3.5 flex-shrink-0 text-tertiary" />
          )}
        </MenuTrigger>
        <MenuContent side="top" align="start" sideOffset={8} className="w-[264px] !rounded-xl !p-1.5">
          {user && (
            <>
              <div className="flex items-center gap-2.5 px-2 pb-2.5 pt-1.5">
                <Avatar userId={user.id} src={user.avatarURL} name={name} size={28} className="rounded-full !shadow-none flex-shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium text-main">{name}</div>
                  {user.email && <div className="truncate text-[12px] text-tertiary">{user.email}</div>}
                </div>
              </div>
              <MenuSeparator />
            </>
          )}
          <MenuGroup>
            <MenuGroupLabel>{t('Teams')}</MenuGroupLabel>
            {teamSegment?.options?.length ? (
              renderWorkspaceMenuOptions(teamSegment.options)
            ) : (
              <div className="px-2.5 py-2 text-tertiary text-[12.5px]">
                {teamSegment?.emptyText || t('No teams')}
              </div>
            )}
            {onCreateTeam && (
              <MenuItem icon={<Users className="h-3.5 w-3.5" />} onClick={() => onCreateTeam()}>
                {t('Create or join team')}
              </MenuItem>
            )}
          </MenuGroup>
          {(onOpenComputers || onOpenSettings || onOpenMyPreferences) && <MenuSeparator />}
          {onOpenComputers && (
            <MenuItem
              icon={<Monitor className="h-3.5 w-3.5" />}
              hint={<Kbd combo="mod+shift+e" />}
              onClick={onOpenComputers}
            >
              {t('Computers & runtimes')}
            </MenuItem>
          )}
          {onOpenSettings && (
            <MenuItem
              icon={<Settings className="h-3.5 w-3.5" />}
              hint={<Kbd combo="mod+shift+," />}
              onClick={() => onOpenSettings()}
            >
              {t('Team settings')}
            </MenuItem>
          )}
          {onOpenMyPreferences && (
            <MenuItem icon={<SlidersHorizontal className="h-3.5 w-3.5" />} onClick={() => onOpenMyPreferences()}>
              {t('My preferences')}
            </MenuItem>
          )}
          <MenuSeparator />
          {help.items}
          {user && (
            <>
              <MenuSeparator />
              <SidebarAccountItems waiting={waiting} />
              <MenuSeparator />
              {onOpenUserSettings && (
                <MenuItem
                  icon={<Settings className="h-3.5 w-3.5" />}
                  hint={<Kbd combo="mod+," />}
                  onClick={() => onOpenUserSettings()}
                >
                  {t('Settings')}
                </MenuItem>
              )}
              <MenuItem icon={<LogOut className="h-3.5 w-3.5" />} onClick={() => onLogout()}>
                {t('Log out')}
              </MenuItem>
              {waiting.length > 0 && (
                <MenuItem
                  icon={<Users className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const undo = signOutLocally()

                    // Said, not downgraded to signing out of this account alone; and
                    // this window's drafts come back, since every account stays.
                    void api.authSignOutAllAccounts().catch((e: unknown) => {
                      undo(user)
                      toast.apiError(t('Could not log out'), e)
                    })
                  }}
                >
                  {t('Log out of all accounts')}
                </MenuItem>
              )}
            </>
          )}
        </MenuContent>
      </Menu>
      {pendingInvitations.length > 0 && (
        <SidebarInvitations
          invitations={pendingInvitations}
          onAccept={onAcceptInvitation}
          onReject={onRejectInvitation}
        />
      )}
      {help.overlays}
    </div>
  )
}
