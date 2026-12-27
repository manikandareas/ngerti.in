// Everything that is set up once and visited now and then.
import { useIsFocused, useRouter } from 'expo-router'
import { openBrowserAsync } from 'expo-web-browser'
import {
  Bell,
  Brain,
  ExternalLink,
  FileText,
  ChartColumn,
  ChevronRight,
  KeyRound,
  LogOut,
  Trash2,
  ShieldCheck,
  Monitor,
  Boxes,
  Server,
  Users,
} from 'lucide-react-native'
import { useState } from 'react'
import { Alert, View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { servers } from '../../api/servers'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { day } from '../../copy/time'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { initials, Person } from '../../kit/person'
import { Heading, Row } from '../../kit/rows'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { ServerSheet } from '../shell/server-sheet'

import { useAccount } from './account'
import { DeleteSheet } from './delete-sheet'
import { ThemeRow } from './theme-row'

import type { LucideIcon } from '../../kit/icon'

export const PAGES = {
  computers: Monitor,
  market: Boxes,
  files: FileText,
  logins: KeyRound,
  memory: Brain,
  usage: ChartColumn,
  members: Users,
  notifications: Bell,
  security: ShieldCheck,
} satisfies Record<string, LucideIcon>

export type PageName = keyof typeof PAGES

const WORKPLACE: PageName[] = ['computers', 'members', 'market', 'files']
const PEOPLE: PageName[] = ['notifications', 'memory', 'logins', 'security', 'usage']

export function PageRow({ name }: { name: PageName }) {
  const router = useRouter()
  const [title, about] = copy().account.pages[name]

  return (
    <Row
      lead={<Icon of={PAGES[name]} size={23} className="text-secondary" />}
      title={title}
      label={[title, about].join(', ')}
      onPress={() => router.push(`/account/${name}`)}
    />
  )
}

function Divider() {
  return <View className="mx-5 h-px bg-line-control/70" />
}

export function Account() {
  const router = useRouter()
  const account = useAccount()
  const server = useServer()?.server
  const web = useServerConfig().data?.webUrl ?? server?.origin
  const now = useNow(60_000, useIsFocused())
  const [switching, setSwitching] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { person, role, teamName, deletion } = account
  const words = copy().account
  const name = person?.name?.trim()
  const title = name && name !== person?.email ? name : person?.email?.split('@')[0] || teamName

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
      <Page title={copy().mobile.settings} refresh={account.refetch}>
        <Ready status={account.status} onRetry={() => void account.refetch()}>
          <View className="flex-row items-center gap-3 px-5 pb-5 pt-4">
            {person?.photo ? (
              <Person name={title ?? ''} photo={person.photo} size={64} />
            ) : (
              <View className="size-16 items-center justify-center rounded-full bg-surface-sunken">
                <T className="text-[18px] font-semibold">{initials(title ?? '')}</T>
              </View>
            )}
            <View className="min-w-0 flex-1">
              <T
                accessibilityRole="header"
                numberOfLines={1}
                className="text-[21px] font-semibold tracking-[-0.3px]"
              >
                {title}
              </T>
              <T numberOfLines={1} className="mt-0.5 text-[14px] text-tertiary">
                {person?.email ?? teamName}
              </T>
            </View>
          </View>
        </Ready>
        {server && (
          <Row
            lead={<Icon of={Server} className="text-secondary" />}
            title={server.name}
            note={[
              role &&
                (teamName && teamName !== server.name
                  ? words.roleIn(words.roles[role], teamName)
                  : words.roles[role]),
              copy().servers.change,
            ]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => setSwitching(true)}
          />
        )}
        <View className="pt-2">
          <Heading>{words.workplace}</Heading>
          {WORKPLACE.map((name, index) => (
            <View key={name}>
              {index > 0 && <Divider />}
              <PageRow name={name} />
            </View>
          ))}
        </View>
        <View className="pt-2">
          <Heading>{words.people}</Heading>
          <ThemeRow />
          {PEOPLE.map((name) => (
            <View key={name}>
              <Divider />
              <PageRow name={name} />
            </View>
          ))}
        </View>
        <Divider />
        <Row
          lead={<Icon of={ExternalLink} size={23} className="text-secondary" />}
          title={words.web}
          note={words.webAbout}
          end={null}
          onPress={() => web && void openBrowserAsync(web)}
        />
        <View className="pt-4">
          <Row
            lead={<Icon of={LogOut} className="text-status-danger" />}
            end={<Icon of={ChevronRight} size={17} className="text-status-danger" />}
            title={<T className="text-status-danger">{words.signOut}</T>}
            label={copy().servers.leaveServer(server?.name ?? '')}
            onPress={leave}
          />
          <Divider />
          {deletion ? (
            <T className="px-5 py-3 text-[15px] leading-snug text-secondary">
              {words.deletionAsked(day(Date.parse(deletion.dueAt), now))}
            </T>
          ) : (
            <Row
              lead={<Icon of={Trash2} className="text-status-danger" />}
              end={<Icon of={ChevronRight} size={17} className="text-status-danger" />}
              title={<T className="text-status-danger">{words.remove}</T>}
              label={words.remove}
              onPress={person ? () => setDeleting(true) : undefined}
            />
          )}
        </View>
      </Page>
      <ServerSheet open={switching} onClose={() => setSwitching(false)} />
      <DeleteSheet account={account} open={deleting} onClose={() => setDeleting(false)} />
    </>
  )
}
