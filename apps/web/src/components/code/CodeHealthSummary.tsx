import { t } from '../../i18n'
import { Button } from '../ui/button'

import { ChartNoAxesColumn, ChevronRight } from './icons'
import { numeric, health } from './useCodeStatus'

import type { CodeStatusQuery } from './useCodeStatus'

export function CodeHealthSummary({ query, open }: { query: CodeStatusQuery; open: () => void }) {
  const data = query.isSuccess ? query.data : undefined
  const context = data?.contextWindow

  return (
    <Button
      variant="plain"
      className="flex items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-state-hover"
      type="button"
      onClick={open}
    >
      <ChartNoAxesColumn size={15} className="shrink-0 text-tertiary" />
      <span className="grid min-w-0 grow gap-0.5">
        <span className="truncate font-medium text-main">{t('Usage and health')}</span>
        <span className="truncate text-tertiary">
          {data ? health(data.host) : query.isError ? t('Check connection') : t('Checking…')}
          {context
            ? ` · ${t('{percent}% context', {
                percent: String(Math.round((context.used / context.size) * 100)),
              })}`
            : data?.usage?.totalTokens !== undefined
              ? ` · ${numeric(data.usage.totalTokens)} ${t('tokens')}`
              : ''}
        </span>
      </span>
      <ChevronRight size={13} />
    </Button>
  )
}
