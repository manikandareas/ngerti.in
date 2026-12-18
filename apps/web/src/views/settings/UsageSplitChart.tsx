import { useState } from 'react'

import { t } from '../../i18n'

import { formatTokens, formatUsd } from './tokenUsagePresentation'
import { providerColor, providerName } from './usageSeries'

import type { UsagePoint } from './usageSeries'

export function UsageSplitChart({
  points,
  providers,
  cost,
}: {
  points: UsagePoint[]
  providers: string[]
  cost: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const format = cost ? formatUsd : formatTokens
  const peak = Math.max(
    0,
    ...points.map((p) => Math.max(0, ...[...p.values.values()].map((n) => n ?? 0))),
  )
  const unit = 10 ** Math.floor(Math.log10(peak || 1))
  const max = Math.ceil((peak || 1) / unit) * unit
  const x = (i: number) => (i * 960) / (points.length - 1)
  const y = (value: number) => 220 - (value * 220) / max
  const index = hover !== null && hover >= 0 && hover < points.length ? hover : null
  const ticks = [0, 1, 2, 3, 4]
  const paths = providers.map((provider) => {
    const values = points.map((p) => p.values.get(provider))
    const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v ?? 0)}`).join(' ')

    return { provider, line, color: providerColor(provider) }
  })

  return (
    <div className="mt-5 flex gap-2 text-[11px] text-tertiary tabular-nums">
      <div className="flex h-52 flex-col justify-between text-right">
        {ticks.map((n) => (
          <span key={n} className="relative h-0">
            <span className="relative -top-2">
              {format(cost ? (max * (4 - n)) / 4 : Math.round((max * (4 - n)) / 4))}
            </span>
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className="relative h-52 cursor-crosshair"
          role="slider"
          tabIndex={0}
          aria-label={cost ? t('Cost by provider') : t('Tokens by provider')}
          aria-valuemin={0}
          aria-valuemax={points.length - 1}
          aria-valuenow={index ?? 0}
          aria-valuetext={[
            points[index ?? 0].label,
            ...providers.map((p) => {
              const amount = points[index ?? 0].values.get(p)

              return `${providerName(p)} ${amount === null ? t('No list price') : format(amount ?? 0)}`
            }),
          ].join(', ')}
          onFocus={() => setHover((i) => i ?? 0)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              setHover(
                Math.max(
                  0,
                  Math.min(points.length - 1, (index ?? 0) + (e.key === 'ArrowRight' ? 1 : -1)),
                ),
              )
            }
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()

            setHover(Math.round(((e.clientX - rect.left) / rect.width) * (points.length - 1)))
          }}
          onPointerLeave={() => setHover(null)}
        >
          <svg
            viewBox="0 0 960 220"
            preserveAspectRatio="none"
            className="size-full overflow-visible"
            aria-hidden
          >
            {ticks.map((i) => (
              <line
                key={i}
                x1="0"
                x2="960"
                y1={55 * i}
                y2={55 * i}
                stroke="currentColor"
                className="text-line-control"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <svg
            viewBox="0 0 960 220"
            preserveAspectRatio="none"
            className="t-usage-plot absolute inset-0 size-full overflow-visible"
            aria-hidden
          >
            {paths.map(({ provider, line, color }) => (
              <path key={provider} d={`${line} L960 220 L0 220 Z`} fill={color} fillOpacity=".12" />
            ))}
            {paths.map(({ provider, line, color }) => (
              <path
                key={provider}
                d={line}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {index !== null && (
            <div
              className="pointer-events-none absolute inset-y-0 z-10 border-l border-line-control"
              style={{ left: `${(index / (points.length - 1)) * 100}%` }}
            >
              {paths.map(({ provider, color }) => (
                <span
                  key={provider}
                  className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface-canvas"
                  style={{
                    background: color,
                    top: `${y(points[index].values.get(provider) ?? 0) / 2.2}%`,
                  }}
                />
              ))}
              <div
                className={`absolute top-3 w-max rounded-lg border border-line-control bg-surface-raised px-3 py-2 shadow-lg ${
                  index >= points.length / 2 ? 'right-2' : 'left-2'
                }`}
              >
                <div className="mb-1">{points[index].label}</div>
                {providers.map((p) => {
                  const value = points[index].values.get(p)

                  return (
                    <div key={p} className="flex items-center gap-2 py-0.5 text-main">
                      <span
                        className="size-2 rounded-full"
                        style={{ background: providerColor(p) }}
                      />
                      {providerName(p)}
                      <span className="ml-auto pl-3">
                        {value === null ? '—' : format(value ?? 0)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        <div className="mt-2 flex justify-between gap-1 whitespace-nowrap">
          {ticks.map((i) => (
            <span key={i} className="even:hidden @xl:even:block">
              {points[Math.round((i * (points.length - 1)) / 4)].label}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
