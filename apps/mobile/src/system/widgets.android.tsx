import { Column, Image, Row, Text } from '@expo/ui/jetpack-compose'
import {
  background,
  fillMaxSize,
  openURL,
  paddingAll,
  size,
} from '@expo/ui/jetpack-compose/modifiers'
import { createWidget } from 'expo-widgets'

import type { Snapshot } from './snapshot'

const Office = (data: Snapshot) => {
  'widget'
  const ink = '#302119'
  const muted = '#765239'

  return (
    <Column
      modifiers={[fillMaxSize(), background('#FFE4BB'), openURL('ngertiin:///'), paddingAll(12)]}
      verticalArrangement="spaceBetween"
    >
      <Text color={ink} style={{ fontSize: 15, fontWeight: '600' }} maxLines={1}>
        {data.working || 'Ngertiin'}
      </Text>
      <Row horizontalArrangement={{ spacedBy: 18 }}>
        {(data.bots ?? []).map((bot, i) => (
          <Column key={i} horizontalAlignment="center">
            {bot.face ? <Image source={{ uri: bot.face }} modifiers={[size(40, 40)]} /> : null}
            <Text color={ink} maxLines={1} style={{ fontSize: 13 }}>
              {bot.name}
            </Text>
            <Text color={muted} maxLines={1} style={{ fontSize: 11 }}>
              {bot.state}
            </Text>
          </Column>
        ))}
      </Row>
      <Text color={muted} maxLines={1} style={{ fontSize: 11 }}>
        {[data.next || data.unread, data.updated].filter(Boolean).join(' · ')}
      </Text>
    </Column>
  )
}

const Waiting = (data: Snapshot) => {
  'widget'
  const ink = '#281811'

  return (
    <Column
      modifiers={[fillMaxSize(), background('#FF826D'), openURL('ngertiin://deck'), paddingAll(12)]}
      verticalArrangement="center"
    >
      <Row verticalAlignment="center" horizontalArrangement={{ spacedBy: 6 }}>
        <Text color={ink} style={{ fontSize: 48, fontWeight: 'bold' }}>
          {String(data.count ?? 0)}
        </Text>
        {(data.bots ?? [])
          .filter((bot) => bot.face)
          .slice(0, 2)
          .map((bot, i) => (
            <Image key={i} source={{ uri: bot.face! }} modifiers={[size(26, 26)]} />
          ))}
      </Row>
      <Text color={ink} style={{ fontSize: 15, fontWeight: '600' }}>
        {data.waiting || 'Ngertiin'}
      </Text>
      {data.updated ? (
        <Text color={ink} style={{ fontSize: 11 }}>
          {data.updated}
        </Text>
      ) : null}
    </Column>
  )
}

const Talk = (data: Snapshot) => {
  'widget'

  return (
    <Column
      modifiers={[fillMaxSize(), background('#17161C'), openURL('ngertiin://talk'), paddingAll(14)]}
      verticalArrangement="center"
    >
      <Text color="#FF826D" style={{ fontSize: 28, fontWeight: 'bold' }}>
        ▂▆█▃▅▂
      </Text>
      <Text color="#FAFAFA" style={{ fontSize: 18, fontWeight: '600' }}>
        {data.talk || 'Ngertiin'}
      </Text>
    </Column>
  )
}

const widgets = [
  createWidget('Office', Office),
  createWidget('Waiting', Waiting),
  createWidget('Talk', Talk),
]

// Android only accepts a snapshot. Always carry its time, even when no new push wakes the app.
export function publishWidgets(view: Snapshot, _at: number) {
  for (const widget of widgets) widget.updateSnapshot(view)
}
