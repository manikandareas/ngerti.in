// Making a Bot: shuffle a face, give it a name, choose where it works.
import { useRouter } from 'expo-router'
import { Check, Dices } from 'lucide-react-native'
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useCSSVariable } from 'uniwind'

import { ApiError } from '../../api/client'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { Sprite } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Page, Ready } from '../../kit/page'
import { Press } from '../../kit/press'
import { ProviderIcon } from '../../kit/provider-icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'
import { canStartBot, useComputers } from '../account/computers'

import { useCreateBot } from './create'
import { shuffle } from './recipe'

const HOP = { stiffness: 420, damping: 13 }

export function NewBot() {
  const router = useRouter()
  const online = useOnline()
  const reduced = useReducedMotion()
  const { bottom } = useInsets()
  const hint = useCSSVariable('--color-tertiary') as string
  const { rows: computers, status, refetch } = useComputers()
  const awake = computers.filter((row) => row.awake)
  const create = useCreateBot()
  const [avatar, setAvatar] = useState(shuffle)
  const [name, setName] = useState('')
  const [picking, setPicking] = useState(false)
  const [runtimeId, setRuntime] = useState<string>()
  const [chosen, setChosen] = useState<string>()
  const [busy, setBusy] = useState(false)
  const turn = useSharedValue(0)
  const size = useSharedValue(1)
  const hop = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get()}deg` }, { scale: size.get() }],
  }))
  const ready = awake.filter(({ runtimes }) => runtimes.some(({ signIn }) => canStartBot(signIn)))
  // A computer disappearing must not silently move a person's choice to another one.
  const home = chosen ? ready.find(({ id }) => id === chosen)?.id : ready[0]?.id
  const runtimes =
    ready.find((c) => c.id === home)?.runtimes.filter((r) => canStartBot(r.signIn)) ?? []
  const runtime = runtimeId
    ? runtimes.find((r) => r.id === runtimeId)
    : runtimes.length === 1
      ? runtimes[0]
      : undefined
  const words = copy().newBot

  function roll() {
    haptics.threshold()
    setAvatar(shuffle())
    if (reduced) return
    turn.set(-14)
    size.set(0.8)
    turn.set(withSpring(0, HOP))
    size.set(withSpring(1, HOP))
  }

  async function join() {
    if (busy || !home || !runtime) return
    setBusy(true)
    try {
      const chat = await create({
        name: name.trim(),
        avatar,
        deviceId: home,
        runtimeId: runtime.id,
      })

      haptics.success()
      router.replace(`/chat/${chat}`)
    } catch (error) {
      haptics.warning()
      snack.show({
        text:
          error instanceof ApiError && error.code === 'no_runtime' ? words.noAgent : words.failed,
      })
      setBusy(false)
    }
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <Page title={words.title} refresh={refetch}>
        <Press
          still
          accessibilityLabel={words.shuffle}
          onPress={roll}
          className="min-h-[154px] items-center justify-center pb-10"
        >
          <Animated.View style={hop}>
            <Sprite avatar={avatar} size={96} state="idle" />
          </Animated.View>
          <View className="absolute bottom-1 min-h-11 flex-row items-center gap-2 rounded-full bg-surface-sunken px-5">
            <Icon of={Dices} size={19} />
            <T className="text-[15px] font-medium">{words.shuffle}</T>
          </View>
        </Press>
        <T className="mx-5 mb-2 mt-5 text-[14px] font-medium text-secondary">{words.name}</T>
        <TextInput
          value={name}
          onChangeText={setName}
          maxLength={120}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          accessibilityLabel={words.name}
          placeholder={words.name}
          placeholderTextColor={hint}
          className="mx-5 min-h-[52px] rounded-2xl bg-surface-sunken px-4 text-[17px] text-primary"
        />
        <T
          accessibilityRole="header"
          className="mb-3 mt-5 px-5 text-[14px] font-medium text-secondary"
        >
          {words.where}
        </T>
        <Ready status={status} onRetry={() => void refetch()}>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2.5 px-5">
            {ready.map(({ id, name: label }) => (
              <View key={id} className="min-w-[45%] flex-1">
                <Choice
                  on={id === home}
                  title={label}
                  onPress={() => {
                    setChosen(id)
                    setRuntime(undefined)
                  }}
                />
              </View>
            ))}
          </View>
          {home && (
            <Row
              title={copy().mobile.runtime}
              note={runtime?.name ?? copy().mobile.chooseRuntime}
              lead={runtime && <ProviderIcon of={runtime.provider} />}
              onPress={() => setPicking(true)}
            />
          )}
          {!ready.length && (
            <T className="px-5 text-secondary">{awake.length ? words.noAgent : words.noComputer}</T>
          )}
        </Ready>
      </Page>
      <BottomSheet
        open={picking}
        title={copy().mobile.chooseRuntime}
        onClose={() => setPicking(false)}
      >
        {runtimes.map((r) => (
          <Row
            key={r.id}
            title={r.name}
            lead={<ProviderIcon of={r.provider} />}
            end={r.id === runtime?.id ? <Icon of={Check} className="text-link" /> : null}
            onPress={() => {
              setRuntime(r.id)
              setPicking(false)
            }}
          />
        ))}
      </BottomSheet>
      <View style={{ paddingBottom: bottom + 8 }} className="px-5 pt-2">
        <BigButton
          disabled={busy || !online || !home || !runtime || status !== 'ready' || !name.trim()}
          onPress={() => void join()}
        >
          {busy ? words.joining : words.join}
        </BigButton>
      </View>
    </View>
  )
}
