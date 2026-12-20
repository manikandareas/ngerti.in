import clsx from 'clsx'
import { ArrowLeft, ArrowRight, Check, RotateCcw } from 'lucide-react'

import { Button } from '../components/ui/button'

import { reset, guidance, navigate, link } from './journeys'
import { designHint } from './redesign/hints'

import type { Route } from './journeys'

export function Guide({ route }: { route: Route }) {
  const { journey, index, current, state } = route
  const last = index === journey.steps.length - 1
  const go = (next: number) => {
    navigate(journey.id, next)
    if (next === index || (route.redesign && last && next === 0)) reset()
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4">
        <h2 className="text-lg font-semibold tracking-tight sm:text-[22px]">{journey.name}</h2>
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            aria-label="Sebelumnya"
            disabled={!index}
            onClick={() => go(index - 1)}
          >
            <ArrowLeft size={15} />
            <span className="hidden lg:inline">Sebelumnya</span>
          </Button>
          <Button size="sm" onClick={() => go(last ? 0 : index + 1)}>
            {last ? 'Ulangi alur' : 'Lanjut'}
            {last ? <RotateCcw size={14} /> : <ArrowRight size={15} />}
          </Button>
        </div>
      </div>
      <ol aria-label="Langkah" className="flex items-start gap-1.5 sm:gap-3">
        {journey.steps.map(({ screen, label }, at) => (
          <li key={screen} className="min-w-0 flex-1">
            <a
              href={link(journey.id, at, undefined, route.redesign)}
              aria-label={label}
              onClick={() => {
                if (location.hash === link(journey.id, at, undefined, route.redesign)) reset()
              }}
              aria-current={at === index ? 'step' : undefined}
              className={clsx(
                'group flex flex-col gap-2 text-[13px]',
                at === index ? 'font-semibold' : 'text-tertiary hover:text-main',
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  className={clsx(
                    'grid size-5 shrink-0 place-items-center rounded-full text-[11px] tabular-nums',
                    at === index
                      ? 'bg-action-primary text-inverse'
                      : 'bg-state-selected text-secondary',
                  )}
                >
                  {at < index ? <Check size={12} /> : at + 1}
                </span>
                <span className="hidden truncate sm:inline">{label}</span>
              </span>
              <span
                className={clsx(
                  'h-[3px] rounded-full transition-colors group-hover:bg-line-active',

                  at === index && 'bg-accent-primary',
                  at < index && 'bg-accent-primary/50',
                  at > index && 'bg-line-control',
                )}
              />
            </a>
          </li>
        ))}
      </ol>
      <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-3 sm:flex-nowrap">
        <p
          aria-live="polite"
          className="flex-1 basis-full text-[13px] leading-5 text-secondary sm:basis-0"
        >
          <strong className="mr-1 text-main sm:hidden">{current.label}.</strong>
          {route.redesign ? designHint(route) : guidance(route)}
        </p>
        {current.states && (
          <select
            aria-label="Kondisi"
            className="h-8 max-w-full rounded-lg border border-line-control bg-surface-sheet px-2 text-xs font-medium text-main"
            value={state}
            onChange={(event) => {
              navigate(journey.id, index, event.target.value)
            }}
          >
            {Object.entries(current.states).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>
    </>
  )
}
