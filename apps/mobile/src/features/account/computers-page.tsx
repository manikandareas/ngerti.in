import { useRouter } from 'expo-router'
import { Cloud, Laptop, Monitor, Power, Plus, HardDrive } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { ProviderIcon } from '../../kit/provider-icon'
import { Heading, Row } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { useWake } from '../office/use-wake'

import { useComputers } from './computers'

import type { ComputerRow } from './computers'

export function Computers() {
  const { status, rows, refetch } = useComputers()
  const router = useRouter()
  const { waking, wake } = useWake()
  const words = copy().computers

  return (
    <Page title={words.title} refresh={refetch}>
      <Ready status={status} onRetry={() => void refetch()}>
        {!!rows.length && <Heading>{words.available}</Heading>}
        {rows.map((row) => {
          const screen = row.screen
          const platform =
            (
              {
                darwin: 'macOS',
                macos: 'macOS',
                win32: 'Windows',
                windows: 'Windows',
                linux: 'Linux',
                ubuntu: 'Ubuntu',
              } as Record<string, string>
            )[row.platform?.toLowerCase()] || row.platform
          const kind =
            row.kind === 'mac' ? platform || copy().mobile.computer : words.kind[row.kind]
          const busy = waking.has(row.id)
          const state = busy
            ? copy().office.waking
            : row.awake
              ? words.on
              : row.canWake
                ? words.wake
                : words.off
          const onPress =
            row.awake && screen
              ? () => router.push({ pathname: '/remote', params: { runtime: screen.runtimeId } })
              : !row.awake && row.canWake && !busy
                ? () => void wake(row).then(() => refetch())
                : undefined

          return (
            <Row
              key={row.id}
              lead={
                <Icon
                  of={row.kind === 'cloud' ? Cloud : row.kind === 'box' ? Monitor : Laptop}
                  className="text-secondary"
                />
              }
              title={row.name}
              note={[
                state,
                row.tasks ? words.busy(kind, row.tasks) : row.kind === 'cloud' ? undefined : kind,
                row.mode === 'bridge'
                  ? 'Bridge'
                  : row.mode === 'full_runtime'
                    ? 'Full Runtime'
                    : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
              label={[row.name, kind, row.mode, state, row.awake && screen && words.screen]
                .filter(Boolean)
                .join(', ')}
              end={
                !row.awake && row.canWake ? (
                  <Icon of={Power} size={18} className="text-tertiary" />
                ) : undefined
              }
              onPress={onPress}
            />
          )
        })}
        {rows.map((row) => (
          <Computer key={row.id} row={row} />
        ))}
        {!rows.length && <Empty>{words.empty}</Empty>}
        <BigButton
          tone="quiet"
          className="mx-5 my-5"
          icon={Plus}
          onPress={() => router.push('/connect')}
        >
          {copy().account.connect}
        </BigButton>
      </Ready>
    </Page>
  )
}

function Computer({ row }: { row: ComputerRow }) {
  const words = copy().computers
  const metrics = [
    row.cpu !== undefined && `${words.cpu} ${Math.round(row.cpu * 100)}%`,
    row.memory !== undefined && `${words.memory} ${Math.round(row.memory * 100)}%`,
  ].filter(Boolean)
  const needsMac = !row.awake && !row.canWake && row.kind === 'mac'

  if (!(row.awake && metrics.length) && !row.runtimes.length && !needsMac) return null

  return (
    <View className="mt-2">
      <Heading>{row.name}</Heading>
      {row.awake && !!metrics.length && (
        <Row
          lead={<Icon of={HardDrive} className="text-secondary" />}
          title={metrics.join(' · ')}
          note={row.platform || words.kind[row.kind]}
        />
      )}
      {row.runtimes.map((runtime) => (
        <Row
          key={runtime.id}
          lead={<ProviderIcon of={runtime.provider} size={22} />}
          title={runtime.name}
          note={runtime.signIn === 'unknown' ? copy().mobile.runtime : words[runtime.signIn]}
          noteClass={runtime.signIn === 'signedOut' ? 'text-status-attention' : 'text-tertiary'}
        />
      ))}
      {needsMac && <T className="px-5 py-3 text-[15px] text-secondary">{copy().mobile.localOn}</T>}
    </View>
  )
}
