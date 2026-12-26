import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers'
import { createWidget } from 'expo-widgets'

import { timeline } from './snapshot'

import type { Snapshot } from './snapshot'
import type { WidgetEnvironment } from 'expo-widgets'

const Office = (data: Snapshot) => {
  'widget'
  const ink = foregroundStyle('#302119')
  const muted = foregroundStyle('#765239')

  return (
    <VStack
      alignment="leading"
      spacing={5}
      modifiers={[containerBackground('#FFE4BB', 'widget'), widgetURL('ngertiin:///')]}
    >
      <HStack>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), ink, lineLimit(1)]}>
          {data.working || 'Ngertiin'}
        </Text>
        <Spacer />
        {data.stale && data.updated ? (
          <Text modifiers={[font({ size: 11 }), muted]}>{data.updated}</Text>
        ) : null}
      </HStack>
      <HStack spacing={12}>
        {(data.bots ?? []).map((bot, i) => (
          <VStack key={i} spacing={1} modifiers={[frame({ maxWidth: Infinity })]}>
            {bot.face ? (
              <Image
                uiImage={bot.face}
                modifiers={[resizable(), frame({ width: 43, height: 43 })]}
              />
            ) : null}
            <Text modifiers={[font({ size: 13, weight: 'medium' }), ink, lineLimit(1)]}>
              {bot.name}
            </Text>
            <Text modifiers={[font({ size: 11 }), muted, lineLimit(1)]}>{bot.state}</Text>
          </VStack>
        ))}
      </HStack>
      {data.next || data.unread ? (
        <Text modifiers={[font({ size: 12 }), muted, lineLimit(1)]}>
          {data.next || data.unread}
        </Text>
      ) : null}
    </VStack>
  )
}

const Waiting = (data: Snapshot, env: WidgetEnvironment) => {
  'widget'
  const open = widgetURL('ngertiin://deck')
  const count = String(data.count ?? 0)

  if (env.widgetFamily === 'accessoryCircular')
    return <Text modifiers={[open, font({ size: 23, weight: 'bold' })]}>{count}</Text>
  if (env.widgetFamily === 'accessoryInline')
    return <Text modifiers={[open]}>{`${count} · ${data.waiting || 'Ngertiin'}`}</Text>
  const ink = foregroundStyle('#281811')

  return (
    <VStack
      alignment="leading"
      spacing={3}
      modifiers={[open, containerBackground('#FF826D', 'widget')]}
    >
      <HStack>
        <Text modifiers={[font({ size: 48, weight: 'bold' }), ink]}>{count}</Text>
        <Spacer />
        {(data.bots ?? [])
          .filter((bot) => bot.face)
          .slice(0, 2)
          .map((bot, i) => (
            <Image
              key={i}
              uiImage={bot.face}
              modifiers={[resizable(), frame({ width: 28, height: 28 })]}
            />
          ))}
      </HStack>
      <Text modifiers={[font({ size: 15, weight: 'semibold' }), ink, lineLimit(2)]}>
        {data.waiting || 'Ngertiin'}
      </Text>
      {data.stale && data.updated ? (
        <Text modifiers={[font({ size: 11 }), ink]}>{data.updated}</Text>
      ) : null}
    </VStack>
  )
}

const Talk = (data: Snapshot) => {
  'widget'

  return (
    <VStack
      alignment="leading"
      spacing={10}
      modifiers={[widgetURL('ngertiin://talk'), containerBackground('#17161C', 'widget')]}
    >
      <Image systemName="waveform" size={35} color="#FF826D" />
      <Text
        modifiers={[
          font({ size: 18, weight: 'semibold' }),
          foregroundStyle('#FAFAFA'),
          lineLimit(2),
        ]}
      >
        {data.talk || 'Ngertiin'}
      </Text>
    </VStack>
  )
}

const widgets = [
  createWidget('Office', Office),
  createWidget('Waiting', Waiting),
  createWidget('Talk', Talk),
]

export function publishWidgets(view: Snapshot, at: number) {
  const entries = timeline(view, at, Date.now())

  for (const widget of widgets) widget.updateTimeline(entries)
}
