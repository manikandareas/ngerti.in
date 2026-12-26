import { Column, Image, Row, Text } from '@expo/ui/jetpack-compose'
import { size } from '@expo/ui/jetpack-compose/modifiers'
import { File } from 'expo-file-system'
import Storage from 'expo-sqlite/kv-store'
import { createCustomNotification, widgetsDirectory } from 'expo-widgets'

import { servers } from '../api/servers'
import { copy } from '../copy'

import { cardLink, nextDisplay, readCard, staleCard } from './card'
import { preference } from './push-store'

import type { DisplayState, TurnSession } from './card'
import type { CustomNotificationEnvironment } from 'expo-widgets'

type Content = { face?: string; title: string; subtitle: string; rest: string[] }

const TurnNotification = (props: Content, env: CustomNotificationEnvironment) => {
  'widget'
  const dark = env.colorScheme === 'dark'
  const primary = dark ? '#FAFAFA' : '#1E1E1E'
  const secondary = dark ? '#C8C8C8' : '#565656'
  const lead = (
    <Row verticalAlignment="center" horizontalArrangement={{ spacedBy: 10 }}>
      {props.face ? <Image source={{ uri: props.face }} modifiers={[size(42, 42)]} /> : null}
      <Column verticalArrangement={{ spacedBy: 2 }}>
        <Text color={primary} style={{ fontSize: 16, fontWeight: '600' }} maxLines={1}>
          {props.title}
        </Text>
        <Text color={secondary} style={{ fontSize: 14 }} maxLines={1}>
          {props.subtitle}
        </Text>
      </Column>
    </Row>
  )

  return {
    collapsed: lead,
    expanded: (
      <Column verticalArrangement={{ spacedBy: 9 }}>
        {lead}
        {props.rest.map((line, i) => (
          <Text key={i} maxLines={1} color={secondary}>
            {line}
          </Text>
        ))}
      </Column>
    ),
  }
}

const view = createCustomNotification('TurnNotification', TurnNotification)
const key = (id: string) => `turn-${id}`
const title = ({ phase, activity }: TurnSession) =>
  copy().push[phase === 'running' ? activity : phase]
const faceFile = (id: string) =>
  widgetsDirectory ? new File(widgetsDirectory, `${key(id)}.png`) : undefined

async function remove(id: string, asOf?: number) {
  if (asOf) Storage.setItemSync(key(id), JSON.stringify({ runs: [], dismissed: false, asOf }))
  else Storage.removeItemSync(key(id))
  const current = await view.get(key(id))

  if (current) await current.cancel()
  const file = faceFile(id)

  if (file?.exists) file.delete()
}

// Headless deliveries can arrive while a previous update is writing its face.
let work = Promise.resolve()

export function clearTurn(id: string) {
  work = work.then(() => remove(id)).catch(() => undefined)
}

export function updateTurn(text: string) {
  work = work.then(() => display(text)).catch(() => undefined)

  return work
}

async function display(text: string) {
  const card = readCard(text)

  if (!card) return
  const server = servers
    .list()
    .find((s) => s.origin === card.server && s.user.id === card.accountId)

  if (!server) return
  const { id } = server
  const [first, ...rest] = card.sessions

  if (!servers.signedIn(id) || !preference(id).enabled) return remove(id)
  const saved = Storage.getItemSync(key(id))
  const prior = saved ? (JSON.parse(saved) as DisplayState) : null

  if (staleCard(card, prior)) return
  if (!card.active || !first || card.sessions.some((row) => row.teamId !== server.teamId))
    return remove(id, card.asOf)
  const current = await view.get(key(id))
  const next = nextDisplay(card, prior, !!current)

  if (next.dismissed) {
    Storage.setItemSync(key(id), JSON.stringify(next))

    return
  }
  const file = faceFile(id)

  if (first.face && file) await file.write(first.face.split(',')[1], { encoding: 'base64' })
  const props = {
    title: first.title || 'Ngertiin',
    subtitle: title(first),
    face: first.face && file ? file.uri : undefined,
    rest: [
      ...rest.map((row) => `${row.title} · ${title(row)}`),
      ...(card.more ? [`+${String(card.more)}`] : []),
    ],
  }
  const options = { title: props.title, text: props.subtitle, url: cardLink(card), ongoing: true }

  if (current) await current.update(props, options)
  else await view.post(props, { id: key(id), channelId: 'running', ...options })
  Storage.setItemSync(key(id), JSON.stringify(next))
}
