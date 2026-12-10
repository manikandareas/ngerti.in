import { ChevronRight } from 'lucide-react'

import { t } from '../../i18n'

import { BOX_PLANS } from './boxPresentation'
import { useBoxUsage } from './useBoxUsage'

/**
 * Computers' entry to the team's plan, as Linear's AI page links to Usage: what
 * the plan allows at a glance, and the plan page one click away. Hidden where the
 * deployment sets no vCPU limit, since there is no plan to show.
 */
export function ComputerPlanRow({ teamId, onOpen }: { teamId: string; onOpen: () => void }) {
  const { usage, failed } = useBoxUsage(teamId)

  if (usage?.limitVcpus === null || (!usage && !failed)) return null
  const plan = usage && BOX_PLANS.find(({ vcpus }) => vcpus === usage.limitVcpus)
  const summary = !usage
    ? t('Couldn’t load your plan.')
    : usage.subscribed
      ? t('{plan} · up to {n} vCPU running', {
          plan: plan?.name ?? t('Custom'),
          n: String(usage.limitVcpus),
        })
      : t('No plan yet. Choose one to keep Bots and tasks running while your laptop sleeps.')

  return (
    <button
      type="button"
      data-settings-row={t('Plan & usage')}
      onClick={onOpen}
      className="flex min-h-[58px] w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-state-hover"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium leading-5 text-main">{t('Plan & usage')}</div>
        <div className="mt-0.5 text-[12px] leading-[1.45] text-tertiary">{summary}</div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-tertiary" strokeWidth={1.8} />
    </button>
  )
}
