// Every shared part on one page, to compare with the prototype. Development builds only.
import { Redirect } from 'expo-router'
import { Archive, Info, Search, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Uniwind, useUniwind } from 'uniwind'

import { ROOM_HEIGHT, Room } from '../src/features/office/room'
import { NavBar, TabHeader } from '../src/kit/bars'
import { BigButton, IconButton } from '../src/kit/buttons'
import { Choice } from '../src/kit/choice'
import { Face, Faces } from '../src/kit/face'
import { HoldButton } from '../src/kit/hold-button'
import { Heading, Row } from '../src/kit/rows'
import { Segmented } from '../src/kit/segmented'
import { BottomSheet } from '../src/kit/sheet'
import { snack, SnackHost } from '../src/kit/snack'
import { SwipeRow } from '../src/kit/swipe-row'
import { Switch } from '../src/kit/switch'
import { T } from '../src/kit/text'

import type { RoomBot, RoomComputer } from '../src/features/office/room'

const looks = [
  { avatar: 'mochi', background: 'peach' },
  { avatar: 'aria', background: 'sky' },
  { avatar: 'luna', background: 'lilac' },
]
const bots: RoomBot[] = [
  { id: '1', name: 'Mochi', of: looks[0], state: 'working' },
  { id: '2', name: 'Aria', of: looks[1], state: 'asks' },
  { id: '3', name: 'Luna', of: looks[2], state: 'idle' },
]
const computers: RoomComputer[] = [
  { id: 'a', name: 'MacBook', kind: 'study', power: 'on', canWake: false },
  { id: 'b', name: 'Cloud', kind: 'cloud', power: 'on', canWake: true },
  { id: 'c', name: 'Box', kind: 'server', power: 'off', canWake: true },
]
const themes = [
  ['light', 'Paper'],
  ['dark', 'Ink'],
] as const

export default function Kit() {
  const { theme } = useUniwind()
  const [on, setOn] = useState(true)
  const [sheet, setSheet] = useState(false)
  const [picked, setPicked] = useState(0)

  if (!__DEV__) return <Redirect href="/" />

  return (
    <View className="flex-1 bg-surface-canvas">
      <NavBar title="Kit" note="Semua bagian" right={<IconButton icon={Info} label="Info" />} />
      <ScrollView contentContainerClassName="pb-40">
        <Segmented
          label="Tema"
          options={themes}
          value={theme === 'dark' ? 'dark' : 'light'}
          onChange={(next) => Uniwind.setTheme(next)}
        />
        <TabHeader title="Kantor">
          <IconButton icon={Search} label="Cari" />
        </TabHeader>
        <ScrollView horizontal pagingEnabled style={{ height: ROOM_HEIGHT }}>
          {computers.map((computer) => (
            <Room
              key={computer.id}
              computer={computer}
              bots={computer.id === 'b' ? bots.slice(0, 1) : bots}
              current
              onBot={(bot) => snack.show({ text: bot.name })}
              onBotHold={() => setSheet(true)}
              onWake={() => snack.show({ text: 'Lampu' })}
            />
          ))}
        </ScrollView>
        <Heading>Baris</Heading>
        <SwipeRow
          action="Arsipkan"
          icon={Archive}
          onAction={() => snack.show({ text: 'Mochi diarsipkan', undo: () => undefined })}
        >
          <Row
            lead={<Face of={looks[0]} size={56} state="working" />}
            title="Geser ke kiri"
            note="Tarik jauh untuk langsung menjalankan"
            onPress={() => setSheet(true)}
          />
        </SwipeRow>
        <SwipeRow action="Hapus" icon={Trash2} tone="danger" onAction={() => undefined}>
          <Row
            lead={<Faces of={looks} size={56} />}
            title="Grup"
            note="Bahaya"
            onPress={() => undefined}
          />
        </SwipeRow>
        <Row title="Dengan saklar" end={<Switch label="Saklar" on={on} onChange={setOn} />} />
        <View className="gap-2.5 px-5 pt-4">
          {['Satu', 'Dua'].map((title, i) => (
            <Choice
              key={title}
              title={title}
              note="Penjelasan singkat"
              on={picked === i}
              onPress={() => setPicked(i)}
            />
          ))}
          <BigButton onPress={() => setSheet(true)}>Buka sheet</BigButton>
          <BigButton tone="quiet" icon={Search}>
            Tenang
          </BigButton>
          <View className="flex-row gap-2.5">
            <HoldButton onDone={() => snack.show({ text: 'Ditahan penuh' })}>Tahan</HoldButton>
            <BigButton tone="accent" className="flex-1">
              Aksen
            </BigButton>
          </View>
        </View>
      </ScrollView>
      <BottomSheet open={sheet} title="Sheet" onClose={() => setSheet(false)}>
        <Row title="Tutup" onPress={() => setSheet(false)} />
        <T className="px-6 py-3 text-secondary">Tarik ke bawah untuk menutup.</T>
      </BottomSheet>
      <SnackHost overTabs={false} />
    </View>
  )
}
