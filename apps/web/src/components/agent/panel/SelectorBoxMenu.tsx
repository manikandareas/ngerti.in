import clsx from 'clsx'
import { Box, Check, ChevronRight, KeyRound, Laptop, LogIn } from 'lucide-react'

import { t } from '../../../i18n'
import { providerBilledToLabel, providerBillingBadge } from '../../../lib/providerPresentation'
import { quotaSharedWith } from '../../../lib/runtimeQuota'
import { SHARED_COMPUTER_PRIVACY } from '../../../lib/sharedComputerDisclosure'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { RuntimeUsageBar } from '../../../views/settings/RuntimeUsageBar'
import { SharedComputerLearnMore } from '../../SharedComputerLearnMore'
import { MenuContent, MenuItem, MenuSubmenu, MenuSubmenuTrigger } from '../../ui/menu'

import { AgentFixChip } from './AgentFixChip'
import { agentAskText, agentProblem } from './agentRowFix'
import { adminName } from './agentSignInModel'
import { AgentUpdateBadge } from './AgentUpdateBadge'
import { AgentProviderIcon } from './icons'
import {
  boxAgentName,
  diskMeterHint,
  selectorMetrics,
  sharedBoxOwner,
  showSharedComputerDisclosure,
  signInChoices,
} from './selectorBoxes'
import { SelectorBoxMeters } from './SelectorBoxMeters'

import type { SelectorBox, SelectorMetrics } from './selectorBoxes'
import type { PickerFixes } from './usePickerFixes'
import type { AgentDevice } from '../../../api/device-types'
import type { AgentUpdate } from '../../../hooks/useAgentUpdates'
import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'

export { SelectorBoxMeters } from './SelectorBoxMeters'

/** A quiet extra line: whose a teammate's shared computer is, or which agents share a quota. */
function QuietLine({ text }: { text: string | null }) {
  return (
    text && (
      <span title={text} className="block truncate text-[11px] text-tertiary">
        {text}
      </span>
    )
  )
}

/** One agent: picks it, or starts its fix when it cannot take a turn. */
function AgentRow({
  instance,
  selectedId,
  access,
  quotas,
  updates,
  fixes,
  selectDisabled,
  onSelect,
}: {
  instance: RuntimeInstance
  selectedId?: string
  access?: AgentDevice['access']
  quotas?: ReadonlyMap<string, RuntimeQuota>
  updates: ReadonlyMap<string, AgentUpdate>
  fixes: PickerFixes
  selectDisabled?: boolean
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void
}) {
  const update = updates.get(instance.id)
  const problem = agentProblem(instance, quotas?.get(instance.id), fixes.viewer)
  const pickable = Boolean(onSelect) && (!problem || problem.pickable)
  const name = boxAgentName(instance)
  const admin = instance.kind === 'managed' && adminName(fixes.viewer.members)
  const askToUpdate = admin && t('Ask {name} to update', { name: admin })
  // An API key goes by its own name: Pi runs it, but is not shown.
  const provider = instance.apiKeyOf ? name : AGENT_PROVIDER[instance.provider].label

  return (
    <MenuItem
      className="rounded-lg py-1.5"
      selected={instance.id === selectedId}
      disabled={Boolean(selectDisabled) || Boolean(instance.deletion)}
      icon={
        instance.apiKeyOf ? (
          <KeyRound className="h-3.5 w-3.5" />
        ) : (
          <AgentProviderIcon provider={instance.provider} className="h-3.5 w-3.5" />
        )
      }
      {...(instance.apiKeyOf ? { title: providerBilledToLabel(instance.apiKeyOf.scope) } : {})}
      // A row that cannot take a turn starts its fix instead.
      closeOnClick={pickable}
      onClick={() => {
        if (pickable) onSelect?.(instance.id, access)
        else if (problem?.fix) fixes.run(problem.fix)
      }}
    >
      <span className="flex min-w-0 flex-col py-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={clsx(
              'truncate font-medium',
              problem && !problem.pickable && 'text-secondary',
            )}
          >
            {name}
          </span>
          {problem
            ? problem.fix && <AgentFixChip fix={problem.fix} fixes={fixes} />
            : update && <AgentUpdateBadge update={update} actionable />}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] leading-snug text-secondary">
          <span className="min-w-0 whitespace-normal break-words">
            {[
              name !== provider && provider,
              providerBillingBadge(instance),
              problem?.reason,
              problem?.fix?.kind === 'ask' && agentAskText(problem.fix),
              !problem && update?.state === 'available' && !update.start && askToUpdate,
              instance.deletion && t('Being removed'),
              instance.starting && t('Starting…'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <RuntimeUsageBar quota={quotas?.get(instance.id)} />
        </span>
        <QuietLine text={quotaSharedWith(quotas?.get(instance.id))} />
      </span>
    </MenuItem>
  )
}

/** The providers listed inside one computer, shared between submenu and pinned-project flat modes. */
function BoxProviderItems({
  group,
  metrics,
  listed,
  signIn,
  rowProps,
}: {
  group: SelectorBox
  metrics: SelectorMetrics | null
  listed: RuntimeInstance[]
  signIn: RuntimeInstance[]
  rowProps: Omit<Parameters<typeof AgentRow>[0], 'instance'>
}) {
  return (
    <>
      {metrics && <p className="px-2.5 pb-1.5 text-[10px] text-tertiary">{metrics.capacity}</p>}
      {showSharedComputerDisclosure(group) && (
        <p className="px-2.5 py-2 text-[11px] leading-snug text-secondary">
          {SHARED_COMPUTER_PRIVACY} <SharedComputerLearnMore />
        </p>
      )}
      {listed.map((instance) => (
        <AgentRow key={instance.id} instance={instance} {...rowProps} />
      ))}
      {signIn.length > 0 && (
        <MenuSubmenu>
          <MenuSubmenuTrigger chevron={<ChevronRight className="h-3 w-3" />}>
            <span className="flex items-center gap-2 text-secondary">
              <LogIn className="h-3.5 w-3.5" />
              {t('Sign in to another provider…')}
            </span>
          </MenuSubmenuTrigger>
          <MenuContent className="w-72">
            {signIn.map((instance) => (
              <AgentRow key={instance.id} instance={instance} {...rowProps} />
            ))}
          </MenuContent>
        </MenuSubmenu>
      )}
    </>
  )
}

/** Show accounts grouped by computer. Compact selectors can open each group as a submenu. */
export function SelectorBoxMenu({
  group,
  selectedId,
  metricsUnavailable,
  quotas,
  updates,
  fixes,
  selectDisabled,
  onSelect,
  flat = false,
}: {
  group: SelectorBox
  selectedId?: string
  metricsUnavailable: boolean
  quotas?: ReadonlyMap<string, RuntimeQuota>
  updates: ReadonlyMap<string, AgentUpdate>
  fixes: PickerFixes
  selectDisabled?: boolean
  /** Absent for a teammate's conversation: the list shows state and fixes, nothing to pick. */
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void
  /** Show eligible providers inline under the computer name. */
  flat?: boolean
}) {
  const current = group.agents.some((agent) => agent.id === selectedId)
  const metrics = metricsUnavailable ? null : selectorMetrics(group.device)
  const BoxIcon = group.device?.box || !group.agents[0]?.local ? Box : Laptop
  const sharedBy = sharedBoxOwner(group, fixes.viewer.members)
  const diskHint = diskMeterHint(group, fixes.viewer.members)
  const { listed, signIn } = signInChoices(group.agents, quotas, selectedId)
  const rowProps = {
    selectedId,
    access: group.device?.access,
    quotas,
    updates,
    fixes,
    selectDisabled,
    onSelect,
  }

  if (group.unavailable) {
    const problem = group.agents[0] && agentProblem(group.agents[0], undefined, fixes.viewer)

    return (
      <MenuItem
        icon={<BoxIcon className="h-4 w-4" />}
        closeOnClick={false}
        onClick={() => problem?.fix && fixes.run(problem.fix)}
        hint={problem?.fix && <AgentFixChip fix={problem.fix} fixes={fixes} />}
      >
        <span className="block min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-secondary">{group.label}</span>
            {current && <Check aria-label={t('Current computer')} className="h-3 w-3 shrink-0" />}
            <span className="shrink-0 text-[11px] text-tertiary">
              · {problem?.reason ?? t('Offline')}
            </span>
          </span>
          <QuietLine text={sharedBy} />
        </span>
      </MenuItem>
    )
  }

  const heading = (
    <span className="flex items-start gap-2.5">
      <BoxIcon className="mt-0.5 h-4 w-4 shrink-0 text-tertiary" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">{group.label}</span>
          {current && <Check aria-label={t('Current computer')} className="h-3 w-3 shrink-0" />}
        </span>
        <QuietLine
          text={sharedBy ?? (group.category !== group.label ? (group.category ?? null) : null)}
        />
        {metrics && <SelectorBoxMeters metrics={metrics} diskHint={diskHint} />}
      </span>
    </span>
  )

  if (flat) {
    return (
      <div className="border-b border-line-control/70 pb-1 last:border-none">
        <div className="px-2.5 pb-1 pt-2 text-xs text-secondary">{heading}</div>
        <BoxProviderItems
          group={group}
          metrics={metrics}
          listed={listed}
          signIn={signIn}
          rowProps={rowProps}
        />
      </div>
    )
  }

  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger className="py-3" chevron={<ChevronRight className="h-3 w-3" />}>
        {heading}
      </MenuSubmenuTrigger>
      <MenuContent className="w-72">
        <p className="truncate px-2.5 pb-1 pt-2 text-xs font-medium">{group.label}</p>
        <BoxProviderItems
          group={group}
          metrics={metrics}
          listed={listed}
          signIn={signIn}
          rowProps={rowProps}
        />
      </MenuContent>
    </MenuSubmenu>
  )
}
