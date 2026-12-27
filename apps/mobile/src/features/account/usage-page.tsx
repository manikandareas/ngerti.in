import { useIsFocused } from 'expo-router'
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

import { PersonalBilling } from './personal-billing'
import { useUsage } from './usage'

import type { DayUse, Meter as Quota } from './usage'

const BARS = 116

export function Usage() {
  const { status, meters, week, refetch, hasCloud } = useUsage()
  const words = copy().usage

  return (
    <Page title={words.title} refresh={refetch}>
      <Ready status={status} onRetry={() => void refetch()}>
        <Heading>{words.week}</Heading>
        {!!week.length && (
          <T className="px-5 pt-1 text-[28px] font-semibold tabular-nums">
            {words.total(week.reduce((n, d) => n + d.tokens, 0))}
          </T>
        )}
        <View className="pb-6">
          <Week days={week} />
        </View>
        {meters.map((meter) => (
          <Left key={meter.id} meter={meter} />
        ))}
        {!meters.length && <Empty>{words.none}</Empty>}
        {hasCloud && <PersonalBilling />}
      </Ready>
    </Page>
  )
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** What is left of one plan. A plan without a limit has no bar: there is nothing to measure. */
function Left({ meter }: { meter: Quota }) {
  const now = useNow(60_000, useIsFocused())
  const words = copy().usage
  const { provider, name, window, unit, share, resetsAt, offline } = meter
  const title = name ?? (unit ? words.team[unit] : provider === 'cloud' ? words.credit : provider)
  const left = share === undefined ? undefined : 1 - share
  const resets = resetsAt ? Date.parse(resetsAt) : undefined
  // Without a figure there is nothing that fills up again.
  const notes =
    left === undefined
      ? [offline ? words.asleep : meter.unavailable ? words[meter.unavailable] : words.noLimit]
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
      {days.map(({ at, tokens }, i) => {
        const name = short(at)

        return (
          <View
            key={at}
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
              className={`w-[58%] rounded-full ${
                i === days.length - 1 ? 'bg-accent-primary' : 'bg-action-primary/80'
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
