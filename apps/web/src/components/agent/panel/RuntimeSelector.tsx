import clsx from 'clsx'
import { ChevronDown, HardDrive, KeyRound, Lock, Plus, Settings2 } from 'lucide-react'
import { useState } from 'react'

import { useAgentUpdates } from '../../../hooks/useAgentUpdates'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { t } from '../../../i18n'
import { agentName } from '../../../lib/agentName'
import { providerBillingBadge } from '../../../lib/providerPresentation'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { RuntimeUsageBar } from '../../../views/settings/RuntimeUsageBar'
import { useAgentDevices } from '../../../views/settings/useAgentDevices'
import { ConfirmDialog } from '../../ConfirmDialog'
import { RuntimeArtwork } from '../../runtime/RuntimeModal'
import { SharedComputerLearnMore } from '../../SharedComputerLearnMore'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../ui/menu'

import { diskFullCopy } from './agentBannerCopy'
import { AgentProviderIcon } from './icons'
import { ProjectMoveDialog } from './ProjectMoveDialog'
import { selectedAgentReachability } from './runtimeControlSignOut'
import { selectorBoxes } from './selectorBoxes'
import { SelectorBoxMenu } from './SelectorBoxMenu'
import { useClearCachesFix } from './useClearCachesFix'
import { useComputerNotice } from './useComputerNotice'
import { usePickerFixes } from './usePickerFixes'

import type { RuntimeControl } from './runtimeControl'

export type { RuntimeControl } from './runtimeControl'

const AGENT_DOT = {
  ready: { color: 'bg-success', label: t('Computer online · ready') },
  signIn: { color: 'bg-warning', label: t('Computer online · sign-in required') },
  offline: { color: 'bg-error', label: t('Computer offline') },
} as const

export function RuntimeSelector({
  menuOpen,
  onMenuOpenChange,
  teamId,
  canUpdateTeamAgents,
  value,
  options = [],
  quotas,
  onSelect,
  selectDisabled,
  unavailable,
  loading,
  error,
  onSettings,
  sessionId,
  onAddAgent,
  lockedComputer,
  confirm,
  projectMove,
  presentation = 'account',
  hero = false,
  emptyLabel,
  onClear,
}: RuntimeControl & {
  presentation?: 'account' | 'inline' | 'code'
  /** Lets the composer open the list, e.g. from the agent-status banner. */
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
  /** Sized like the hero composer's other controls; compact otherwise. */
  hero?: boolean
  /** Shown when no agent is chosen, in place of "Choose runtime". */
  emptyLabel?: string
  /** Offers a first item that clears the choice, labelled with emptyLabel. */
  onClear?: () => void
}) {
  const owner = useThisComputer()
  const inline = presentation === 'inline'
  const code = presentation === 'code'
  const selected = value?.id ? options.find((instance) => instance.id === value.id) : undefined
  // An API key's entry names the key, never the Pi that runs it.
  const apiKey = Boolean(selected?.apiKeyOf || value?.keyState)
  const providerName = value && !apiKey ? AGENT_PROVIDER[value.provider].label : undefined
  const [internalOpen, setInternalOpen] = useState(false)
  const open = menuOpen ?? internalOpen
  const setOpen = (next: boolean) => {
    setInternalOpen(next)
    onMenuOpenChange?.(next)
  }
  const devices = useAgentDevices(() => 5_000, teamId, {
    metrics: true,
    enabled: open && Boolean(teamId),
    teamId,
  })
  const groups = selectorBoxes(options, devices.list?.devices, owner)
  const label = value?.keyState
    ? value.keyState === 'checking'
      ? t('Checking connection…')
      : t('Account')
    : value
      ? agentName(selected ?? { ...(value.id ? { id: value.id } : {}), label: value.label }, owner)
      : loading
        ? t('Loading computers…')
        : (emptyLabel ?? (lockedComputer ? t('Choose AI provider') : t('Choose account')))
  const updates = useAgentUpdates(teamId, options, canUpdateTeamAgents)
  const { fixes, dialogs } = usePickerFixes({
    teamId,
    isTeamAdmin: Boolean(canUpdateTeamAgents),
    open,
    closeMenu: () => setOpen(false),
    onSettings,
    sessionId,
  })
  const reachability = selectedAgentReachability({ value, options })
  // An almost-full disk still runs the turn, so it is said here rather than above the composer.
  const computer = useComputerNotice({ teamId, value, options })
  const disk = computer.notice?.kind === 'disk' ? diskFullCopy(computer.notice).text : null
  const clearFix = useClearCachesFix(teamId ?? '', computer.device)
  const status = reachability && AGENT_DOT[reachability]
  const dot = disk && reachability === 'ready' ? { color: 'bg-warning', label: disk } : status
  let detail: string | undefined

  if (hero && presentation === 'account' && selected && !value?.keyState) {
    detail = selected.apiKeyOf ? selected.local?.deviceLabel : providerBillingBadge(selected)
  }
  const manage = onAddAgent ?? onSettings
  const title = lockedComputer
    ? `${lockedComputer.label} · ${providerName ?? label}`
    : [label, providerName].filter(Boolean).join(' · ')
  const content = (
    <>
      {value && apiKey && <KeyRound className="h-3.5 w-3.5 shrink-0" />}
      {value && !apiKey && (
        <AgentProviderIcon provider={value.provider} className="h-3.5 w-3.5 shrink-0" />
      )}
      {loading && !value ? (
        <span
          aria-label={t('Loading runtime')}
          role="status"
          className="h-3 w-16 rounded bg-state-selected animate-pulse motion-reduce:animate-none"
        />
      ) : (
        <span
          className={clsx(
            'min-w-0 truncate text-left',
            inline ? 'max-w-32' : 'max-w-48',
            code && 'hidden @[480px]:block',
          )}
          title={label}
        >
          <span className="block truncate font-medium text-main">
            {presentation === 'account' ? label : (providerName ?? label)}
          </span>
          {detail && <span className="block truncate text-[11px] text-secondary">{detail}</span>}
        </span>
      )}
      {/* In a shared toolbar, the account menu shows the quota. */}
      {!inline && value?.id && <RuntimeUsageBar quota={quotas?.get(value.id)} chip />}
      {dot && (
        <span
          role="img"
          aria-label={dot.label}
          title={dot.label}
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot.color}`}
        />
      )}
      {unavailable && <span className="shrink-0 text-status-warning">· {t('Unavailable')}</span>}
    </>
  )
  const classes = clsx(
    hero ? 'min-h-8 px-2.5 py-1' : 'h-7 px-2',
    'flex min-w-0 items-center gap-1.5 text-[12px] text-secondary',
    inline ? 'bc-inline-provider max-w-full shrink-0 rounded-lg' : 'max-w-fit overflow-hidden',
    code && 'rounded-md shrink-0',
    presentation === 'account' && 'rounded-lg grow basis-16',
    hero && presentation === 'account' && 'min-w-[min(100%,136px)]',
  )

  return (
    <>
      {dialogs}
      {clearFix.dialog}
      {projectMove && <ProjectMoveDialog key={projectMove.targetLabel} {...projectMove} />}
      {confirm && (
        <ConfirmDialog
          artwork={<RuntimeArtwork scene="move" />}
          open
          title={confirm.title}
          description={
            <>
              <span className="whitespace-pre-line break-words">{confirm.description}</span>{' '}
              {confirm.sharedComputerDocs && <SharedComputerLearnMore />}
            </>
          }
          confirmLabel={confirm.confirmLabel}
          onConfirm={confirm.onConfirm}
          onClose={confirm.onCancel}
        />
      )}
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger
          data-keep=""
          aria-label={
            lockedComputer
              ? t('AI Provider on {computer}: {label}', {
                  computer: lockedComputer.label,
                  label,
                })
              : t('Computer and AI Provider: {label}', { label })
          }
          title={title}
          className={`${classes} transition-colors hover:bg-state-hover hover:text-main`}
        >
          {content}
          <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
        </MenuTrigger>
        <MenuContent
          side="top"
          align={code ? 'end' : 'start'}
          className="w-[min(336px,calc(100vw-24px))] rounded-2xl"
        >
          <div className="px-2.5 pb-1 pt-2 text-[14px] font-semibold text-main">
            {lockedComputer ? t('Choose AI provider') : t('Choose account')}
          </div>
          {disk && (
            <div className="flex items-start gap-1.5 border-b border-line-control/70 px-2.5 py-2 text-[11px] text-secondary">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
              <span className="min-w-0">{disk}</span>
            </div>
          )}
          {disk && clearFix.clear && (
            <MenuItem
              icon={<HardDrive className="h-3.5 w-3.5" />}
              onClick={() => {
                setOpen(false)
                clearFix.clear?.()
              }}
            >
              {t('Free space')}
            </MenuItem>
          )}
          {lockedComputer && (
            <div className="flex items-center gap-1.5 border-b border-line-control/70 px-2.5 py-2 text-[11px] text-secondary">
              <Lock className="h-3 w-3 shrink-0 text-tertiary" />
              <span className="min-w-0 truncate">
                {t('Pinned to {computer} (Project)', { computer: lockedComputer.label })}
              </span>
            </div>
          )}
          {error && <p className="px-2 py-2 text-xs text-error">{error}</p>}
          {!loading && !error && groups.length === 0 && (
            <p className="px-2 py-2 text-xs text-tertiary">
              {lockedComputer
                ? t(
                    'No eligible AI providers on {computer}. Connect one in Settings → Computers.',
                    {
                      computer: lockedComputer.label,
                    },
                  )
                : t('Connect a computer in Settings → Computers to get started.')}
            </p>
          )}
          <div className="max-h-96 overflow-auto">
            {onClear && (
              <MenuItem disabled={selectDisabled} onClick={onClear}>
                {emptyLabel ?? t('None')}
              </MenuItem>
            )}
            {groups.map((group) => (
              <SelectorBoxMenu
                key={group.id}
                group={group}
                selectedId={value?.id}
                metricsUnavailable={devices.error}
                quotas={quotas}
                updates={updates}
                fixes={fixes}
                selectDisabled={selectDisabled}
                onSelect={onSelect}
                flat={!code || (Boolean(lockedComputer) && groups.length === 1)}
              />
            ))}
          </div>
          {manage && (
            <>
              {groups.length > 0 && <MenuSeparator />}
              <MenuItem
                icon={onAddAgent ? <Plus size={14} /> : <Settings2 size={14} />}
                onClick={() => {
                  setOpen(false)
                  manage()
                }}
              >
                {onAddAgent ? t('Connect account') : t('Manage computers and AI providers')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
    </>
  )
}
