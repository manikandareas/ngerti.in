import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity } from 'expo-widgets'

import type { TurnCard } from './card'
import type { LiveActivityEnvironment } from 'expo-widgets'

// ActivityKit evaluates this function in its own process, even before the app starts.
const TurnActivity = (props: TurnCard, env: LiveActivityEnvironment) => {
  'widget'
  const id = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('id')
  const words = id
    ? {
        think: 'Sedang berpikir',
        read: 'Membaca berkas',
        edit: 'Mengubah berkas',
        execute: 'Menjalankan perintah',
        search: 'Mencari',
        fetch: 'Membuka halaman',
        other: 'Sedang bekerja',
        approval: 'Menunggu izin kamu',
        done: 'Selesai',
        stopped: 'Dihentikan',
        unavailable: 'Tidak terhubung',
      }
    : {
        think: 'Thinking',
        read: 'Reading files',
        edit: 'Editing files',
        execute: 'Running a command',
        search: 'Searching',
        fetch: 'Opening a page',
        other: 'Working',
        approval: 'Waiting for you',
        done: 'Done',
        stopped: 'Stopped',
        unavailable: 'Not connected',
      }
  const [first, ...rest] = props.sessions ?? []
  const line = (session?: TurnCard['sessions'][number]) =>
    !session
      ? ''
      : session.phase === 'running'
        ? (words[session.activity] ?? words.other)
        : (words[session.phase] ?? words.unavailable)
  const face = (size: number) =>
    first?.face?.startsWith('data:image/png;base64,') ? (
      <Image uiImage={first.face} modifiers={[resizable(), frame({ width: size, height: size })]} />
    ) : (
      <Text modifiers={[font({ size: size * 0.65, weight: 'bold' })]}>
        {first?.title?.slice(0, 1) || 'N'}
      </Text>
    )
  const elapsed = (size: number, island = false) => {
    const style = [
      font({ size, weight: 'semibold' }),
      foregroundStyle(island || env.colorScheme === 'dark' ? '#FF826D' : '#AF321B'),
    ]

    if (first?.phase === 'running' && first.startedAt)
      return <Text date={new Date(first.startedAt * 1000)} dateStyle="timer" modifiers={style} />

    const state = first?.phase

    return (
      <Text modifiers={style}>
        {state === 'approval' ? '?' : state === 'done' ? '✓' : state === 'running' ? '…' : '–'}
      </Text>
    )
  }
  const card = (
    <VStack alignment="leading" spacing={6}>
      <HStack spacing={10}>
        {face(48)}
        <VStack alignment="leading" spacing={3}>
          <Text modifiers={[font({ size: 17, weight: 'semibold' }), lineLimit(1)]}>
            {first?.title || 'Ngertiin'}
          </Text>
          <Text modifiers={[font({ size: 14 }), lineLimit(1)]}>{line(first)}</Text>
        </VStack>
        <Spacer />
        {elapsed(20)}
      </HStack>
      {rest.slice(0, 2).map((session) => (
        <Text key={session.id} modifiers={[font({ size: 13 }), lineLimit(1)]}>
          {`${session.title} · ${line(session)}`}
        </Text>
      ))}
      {props.more ? (
        <Text modifiers={[font({ size: 13 })]}>
          {`+${String(props.more)}${id ? ' lagi' : ' more'}`}
        </Text>
      ) : null}
    </VStack>
  )
  const url =
    props.server && props.accountId && first
      ? `ngertiin://turn?server=${encodeURIComponent(props.server)}&accountId=${encodeURIComponent(
          props.accountId,
        )}&teamId=${encodeURIComponent(first.teamId)}&sessionId=${encodeURIComponent(first.id)}`
      : 'ngertiin:///'

  return {
    banner: <HStack modifiers={[padding({ all: 15 }), widgetURL(url)]}>{card}</HStack>,
    compactLeading: face(26),
    compactTrailing: elapsed(14, true),
    minimal: face(22),
    expandedCenter: <HStack modifiers={[widgetURL(url)]}>{card}</HStack>,
  }
}

export const turnActivity = createLiveActivity('TurnActivity', TurnActivity)
