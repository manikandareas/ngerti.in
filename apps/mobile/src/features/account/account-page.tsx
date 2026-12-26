// Everything that is set up once and visited now and then.
import { useRouter } from 'expo-router'
import { openBrowserAsync } from 'expo-web-browser'
import {
  Bell,
  Brain,
  ExternalLink,
  Files,
  Gauge,
  KeyRound,
  LockKeyhole,
  Monitor,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react-native'
import { useState } from 'react'
import { Alert, View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useDevices } from '../../api/hooks'
import { servers } from '../../api/servers'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { day } from '../../copy/time'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { Person } from '../../kit/person'
import { Press } from '../../kit/press'
import { Heading, Row } from '../../kit/rows'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'

import { useAccount } from './account'
import { DeleteSheet } from './delete-sheet'

import type { LucideIcon } from '../../kit/icon'

export const PAGES = {
  computers: Monitor,
  market: Store,
  files: Files,
  logins: KeyRound,
  memory: Brain,
  usage: Gauge,
  members: Users,
  audit: ShieldCheck,
  notifications: Bell,
  security: LockKeyhole,
} satisfies Record<string, LucideIcon>

export type PageName = keyof typeof PAGES

const WORKPLACE: PageName[] = ['computers', 'market', 'files', 'logins']
const PEOPLE: PageName[] = ['memory', 'usage', 'members', 'audit', 'notifications', 'security']

export function PageRow({ name, note }: { name: PageName; note?: string }) {
  const router = useRouter()
  const [title, about] = copy().account.pages[name]

  return (
    <Row
      lead={<Icon of={PAGES[name]} size={23} className="text-secondary" />}
      title={title}
      note={note ?? about}
      onPress={() => router.push(`/account/${name}`)}
    />
  )
}

export function Account() {
  const router = useRouter()
  const account = useAccount()
  const devices = useDevices().data
  const server = useServer()?.server
  const web = useServerConfig().data?.webUrl ?? server?.origin
  const now = useNow(60_000)
  const [deleting, setDeleting] = useState(false)
  const { person, role, teamName, deletion } = account
  const words = copy().account
  const awake = devices?.filter(({ online }) => online).length ?? 0

  const leave = () =>
    Alert.alert(copy().servers.leaveTitle(server?.name ?? ''), copy().servers.leaveNote, [
      { text: copy().common.cancel, style: 'cancel' },
      {
        text: copy().servers.leave,
        style: 'destructive',
        onPress: () =>
          void account.signOut().then(() => {
            if (servers.active()) router.dismissTo('/')
          }),
      },
    ])

  return (
    <>
      <Page title={words.title} refresh={account.refetch}>
        <Ready status={account.status} onRetry={() => void account.refetch()}>
          <View className="flex-row items-center gap-4 px-5 pt-3">
            <Person name={person?.name ?? ''} photo={person?.photo} size={76} />
            <View className="min-w-0 flex-1">
              <T
                accessibilityRole="header"
                numberOfLines={2}
                className="text-[24px] font-semibold tracking-[-0.3px]"
              >
                {person?.name}
              </T>
              <T numberOfLines={2} className="text-tertiary">
                {role && teamName ? words.roleIn(words.roles[role], teamName) : person?.email}
              </T>
            </View>
          </View>
        </Ready>
        <Heading>{words.workplace}</Heading>
        {WORKPLACE.map((name) => (
          <PageRow
            key={name}
            name={name}
            note={
              name === 'computers' && devices
                ? words.computers(awake, devices.length - awake)
                : undefined
            }
          />
        ))}
        <Heading>{words.people}</Heading>
        {PEOPLE.map((name) => (
          <PageRow key={name} name={name} />
        ))}
        <Row
          lead={<Icon of={ExternalLink} size={23} className="text-secondary" />}
          title={words.web}
          note={words.webAbout}
          end={null}
          onPress={() => web && void openBrowserAsync(web)}
        />
        <View className="gap-1 px-5 pt-7">
          <BigButton tone="quiet" onPress={() => router.push('/connect')}>
            {words.connect}
          </BigButton>
          <Press onPress={leave} className="min-h-12 items-center justify-center">
            <T className="font-medium text-status-danger">
              {copy().servers.leaveServer(server?.name ?? '')}
            </T>
          </Press>
          {deletion ? (
            <T className="px-4 pt-1 text-center text-[15px] leading-snug text-secondary">
              {words.deletionAsked(day(Date.parse(deletion.dueAt), now))}
            </T>
          ) : (
            <Press
              onPress={() => setDeleting(true)}
              disabled={!person}
              className="min-h-12 items-center justify-center"
            >
              <T className="text-[15px] text-tertiary">{words.remove}</T>
            </Press>
          )}
        </View>
      </Page>
      <DeleteSheet account={account} open={deleting} onClose={() => setDeleting(false)} />
    </>
  )
}
