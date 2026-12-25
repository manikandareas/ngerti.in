import { View } from 'react-native'

import { copy } from '../../copy'
import { compact } from '../../copy/number'
import { short, when } from '../../copy/time'
import { Meter } from '../../kit/meter'
import { Page, Ready } from '../../kit/page'
import { ProviderIcon } from '../../kit/provider-icon'
import { Heading } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'

import { useUsage } from './usage'

import type { DayUse, Meter as Quota } from './usage'

const BARS = 110

export function Usage() {
  const { status, meters, week, refetch } = useUsage()
  const words = copy().usage

  return (
    <Page title={words.title} refresh={refetch}>
      <Ready status={status} onRetry={() => void refetch()}>
        {meters.map((meter) => (
          <Left key={meter.id} meter={meter} />
        ))}
        {!meters.length && <Empty>{words.none}</Empty>}
        <Heading>{words.week}</Heading>
        <Week days={week} />
      </Ready>
    </Page>
  )
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** What is left of one plan. A plan without a limit has no bar: there is nothing to measure. */
function Left({ meter }: { meter: Quota }) {
  const now = useNow(60_000)
  const words = copy().usage
  const { provider, name, window, unit, share, resetsAt, offline } = meter
  const title = name ?? (unit ? words.team[unit] : words.credit)
  const left = share === undefined ? undefined : 1 - share
  const resets = resetsAt ? Date.parse(resetsAt) : undefined
  // Without a figure there is nothing that fills up again.
  const notes =
    left === undefined
      ? [offline ? words.asleep : words.noLimit]
      : [
          window && words.window(window),
          resets !== undefined && resets > now ? words.resets(when(resets, now)) : undefined,
          offline ? words.old : undefined,
        ].filter(Boolean)

  return (
    <View className="px-5 pb-6 pt-3">
      <View className="flex-row items-center gap-2.5">
        {provider !== 'cloud' && <ProviderIcon of={provider} size={19} />}
        <T className="flex-1 font-medium">{title}</T>
        {left !== undefined && (
          <T className="font-medium tabular-nums">{words.left(Math.round(left * 100))}</T>
        )}
      </View>
      {left !== undefined && (
        <View className="mt-2.5">
          <Meter value={left} label={words.leftOf(title)} warn={left < 0.1} />
        </View>
      )}
      {notes.length > 0 && (
        <T className="mt-2 text-[15px] text-tertiary">{sentence(notes.join(' · '))}</T>
      )}
    </View>
  )
}

function Week({ days }: { days: DayUse[] }) {
  const most = Math.max(1, ...days.map(({ tokens }) => tokens))

  return (
    <View className="flex-row items-end gap-2.5 px-5 pt-4">
      {days.map(({ date, tokens }, i) => {
        // The date is a day of its own, not a moment, so it is read as one here.
        const name = short(new Date(`${date}T12:00:00`))

        return (
          <View
            key={date}
            accessible
            accessibilityLabel={copy().usage.day(name, compact(tokens))}
            className="flex-1 items-center gap-1.5"
          >
            <T
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              className="text-[12px] tabular-nums text-tertiary"
            >
              {compact(tokens)}
            </T>
            <View
              style={{ height: Math.max(3, (tokens / most) * BARS) }}
              className={`w-full rounded-t-[6px] ${
                i === days.length - 1 ? 'bg-accent-primary' : 'bg-line-control'
              }`}
            />
            <T maxFontSizeMultiplier={1.2} className="text-[13px] text-tertiary">
              {name}
            </T>
          </View>
        )
      })}
    </View>
  )
}
