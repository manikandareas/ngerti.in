import { openAuthSessionAsync } from 'expo-web-browser'
import { Puzzle, Trash2 } from 'lucide-react-native'
import { useDeferredValue, useState } from 'react'
import { Alert, Image, View } from 'react-native'
import { SvgUri } from 'react-native-svg'

import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { Press } from '../../kit/press'
import { Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { Segmented } from '../../kit/segmented'
import { snack } from '../../kit/snack'
import { Empty } from '../../kit/state'
import { SwipeRow } from '../../kit/swipe-row'
import { T } from '../../kit/text'

import { useMarket } from './market'

import type { AppRow, SkillRow } from './market'

type Shelf = 'apps' | 'skills'

export function Market() {
  const words = copy().market
  const [shelf, setShelf] = useState<Shelf>('apps')
  const [text, setText] = useState('')
  const market = useMarket(useDeferredValue(text))
  const [busy, setBusy] = useState<string | null>(null)
  const { status, rows, canConnect } = market.apps

  async function connect({ id, name, connectionId }: AppRow) {
    setBusy(id)
    try {
      if (connectionId) {
        if (!(await market.checkApp(connectionId))) snack.show({ text: words.pending(name) })

        return
      }
      const { url, refresh } = await market.connectApp(id)

      // The provider ends on a page of its own, so the person closes the sheet when done.
      if (url) await openAuthSessionAsync(url)
      await refresh()
    } catch {
      haptics.warning()
      snack.show({ text: words.failed(name) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page title={words.title} refresh={market.refetch}>
      <View className="pb-3 pt-2">
        <Segmented
          label={words.shelf}
          options={[
            ['apps', words.apps],
            ['skills', words.skills],
          ]}
          value={shelf}
          onChange={setShelf}
        />
      </View>
      {shelf === 'apps' ? (
        <>
          <SearchField value={text} onChange={setText} label={words.find} />
          <Ready status={status} onRetry={() => void market.refetch()}>
            {rows.map((row) => (
              <Row
                key={row.id}
                lead={<Logo uri={row.logo} />}
                title={row.name}
                note={row.summary}
                end={
                  row.state === 'connected' ? (
                    <T className="text-[15px] text-tertiary">{words.connected}</T>
                  ) : canConnect && row.canManage !== false ? (
                    <Press
                      disabled={busy !== null}
                      accessibilityLabel={`${row.state === 'signIn' ? words.check : words.connect} ${row.name}`}
                      onPress={() => void connect(row)}
                      className="min-h-11 justify-center rounded-full bg-surface-sunken px-4 disabled:opacity-40"
                    >
                      <T className="text-[15px] font-semibold">
                        {busy === row.id
                          ? words.connecting
                          : row.state === 'signIn'
                            ? words.check
                            : words.connect}
                      </T>
                    </Press>
                  ) : null
                }
              />
            ))}
            {!rows.length && <Empty>{words.none}</Empty>}
          </Ready>
        </>
      ) : (
        <Ready status={market.skills.status} onRetry={() => void market.refetch()}>
          {market.skills.rows.map((row) => (
            <Skill key={row.id} row={row} onRemove={() => market.removeSkill(row.id)} />
          ))}
          {!market.skills.rows.length && <Empty>{words.noSkill}</Empty>}
        </Ready>
      )}
    </Page>
  )
}

function Skill({ row, onRemove }: { row: SkillRow; onRemove: () => Promise<void> }) {
  const words = copy().market
  const line = (
    <Row
      lead={
        <View className="size-[52px] items-center justify-center rounded-[14px] bg-surface-sunken">
          <Icon of={Puzzle} className="text-secondary" />
        </View>
      }
      title={row.name}
      note={row.description ?? words.scope[row.scope]}
      end={null}
    />
  )

  if (!row.canRemove) return line

  return (
    <SwipeRow
      action={words.remove}
      icon={Trash2}
      tone="danger"
      // Its files are gone afterwards, so there is nothing to undo with.
      onAction={() =>
        Alert.alert(words.removeTitle(row.name), words.removeNote, [
          { text: copy().common.cancel, style: 'cancel' },
          {
            text: words.remove,
            style: 'destructive',
            onPress: () =>
              void onRemove().then(
                () => haptics.success(),
                () => {
                  haptics.warning()
                  snack.show({ text: words.removeFailed(row.name) })
                },
              ),
          },
        ])
      }
    >
      {line}
    </SwipeRow>
  )
}

const ignore = () => undefined

/** Logos are drawn for white paper, so they keep it at night too. */
function Logo({ uri }: { uri: string }) {
  return (
    <View className="size-[52px] items-center justify-center rounded-[14px] border border-black/8 bg-white">
      {uri ? (
        // The catalogue sends drawings, which `Image` cannot show.
        <SvgUri
          uri={uri}
          width={28}
          height={28}
          onError={ignore}
          fallback={
            <Image
              source={{ uri }}
              accessibilityIgnoresInvertColors
              resizeMode="contain"
              style={{ width: 28, height: 28 }}
            />
          }
        />
      ) : (
        <Puzzle size={24} color="#6b6776" />
      )}
    </View>
  )
}
