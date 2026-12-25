import { useRouter } from 'expo-router'
import { Monitor, Power } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Meter } from '../../kit/meter'
import { Page, Ready } from '../../kit/page'
import { ProviderIcon } from '../../kit/provider-icon'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { useWake } from '../office/use-wake'

import { useComputers } from './computers'

import type { ComputerRow } from './computers'

export function Computers() {
  const { status, rows, refetch } = useComputers()
  const { waking, wake } = useWake()
  const words = copy().computers

  return (
    <Page title={words.title} refresh={refetch}>
      <Ready status={status} onRetry={() => void refetch()}>
        {rows.map((row) => (
          <Computer
            key={row.id}
            row={row}
            waking={waking.has(row.id)}
            onWake={() => void wake(row).then(() => refetch())}
          />
        ))}
        {!rows.length && <Empty>{words.empty}</Empty>}
      </Ready>
    </Page>
  )
}

function Computer({
  row,
  waking,
  onWake,
}: {
  row: ComputerRow
  waking: boolean
  onWake: () => void
}) {
  const router = useRouter()
  const words = copy().computers
  const { screen } = row

  return (
    <View className="px-5 pb-8 pt-3">
      <View className="flex-row items-baseline justify-between gap-3">
        <T accessibilityRole="header" className="shrink text-[21px] font-semibold">
          {row.name}
        </T>
        <T className={`text-[15px] ${row.awake ? 'text-status-success' : 'text-tertiary'}`}>
          {row.awake ? words.on : words.off}
        </T>
      </View>
      <T className="text-[15px] text-tertiary">
        {row.tasks ? words.busy(words.kind[row.kind], row.tasks) : words.kind[row.kind]}
      </T>
      {row.awake && row.cpu !== undefined && (
        <View className="mt-4 flex-row gap-5">
          <Load name={words.cpu} value={row.cpu} />
          {row.memory === undefined ? (
            <View className="flex-1" />
          ) : (
            <Load name={words.memory} value={row.memory} />
          )}
        </View>
      )}
      {row.runtimes.length > 0 && (
        <View className="mt-4 gap-3">
          {row.runtimes.map((runtime) => (
            <View key={runtime.id} className="flex-row items-center gap-3">
              <ProviderIcon of={runtime.provider} />
              <View className="flex-1">
                <T>{runtime.name}</T>
                {runtime.signIn !== 'unknown' && (
                  <T
                    className={`text-[15px] ${
                      runtime.signIn === 'signedOut' ? 'text-status-attention' : 'text-tertiary'
                    }`}
                  >
                    {words[runtime.signIn]}
                  </T>
                )}
              </View>
            </View>
          ))}
        </View>
      )}
      {row.awake ? (
        screen && (
          <BigButton
            tone="quiet"
            icon={Monitor}
            onPress={() =>
              router.push({ pathname: '/remote', params: { runtime: screen.runtimeId } })
            }
            className="mt-5"
          >
            {words.screen}
          </BigButton>
        )
      ) : row.canWake ? (
        <BigButton icon={Power} disabled={waking} onPress={onWake} className="mt-5">
          {waking ? copy().office.waking : words.wake}
        </BigButton>
      ) : (
        row.kind === 'mac' && <T className="mt-3 text-[15px] text-secondary">{words.openMac}</T>
      )}
    </View>
  )
}

function Load({ name, value }: { name: string; value: number }) {
  return (
    <View className="flex-1 gap-2">
      <View className="flex-row justify-between">
        <T className="text-[15px] text-secondary">{name}</T>
        <T className="text-[15px] tabular-nums">{Math.round(value * 100)}%</T>
      </View>
      <Meter value={value} label={name} warn={value > 0.9} />
    </View>
  )
}
