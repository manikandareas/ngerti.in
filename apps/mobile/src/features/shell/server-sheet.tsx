import { useQueries } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Check, LogOut, Plus, Server as ServerIcon } from 'lucide-react-native'
import { useSyncExternalStore } from 'react'
import { Alert } from 'react-native'

import { useTeamQuery } from '../../api/hooks'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'
import { keyOf } from '../account/query'
import { hasDrafts } from '../chat/drafts'
import { outbox } from '../chat/outbox'
import { newTask } from '../talk/new-task'

import type { Server } from '../../api/servers'

const useServers = () => useSyncExternalStore(servers.subscribe, servers.list)

/** Whether each server answers now, asked without a session. */
const useReach = (list: Server[], open: boolean) =>
  useQueries({
    queries: list.map(({ id, origin }) => ({
      queryKey: [id, 'reach'],
      queryFn: async () => (await fetch(`${origin}/mobile/config`)).ok,
      enabled: open,
      staleTime: 0,
      gcTime: 0,
      retry: false,
    })),
  })

export function ServerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const online = useOnline()
  const list = useServers()
  const active = useSyncExternalStore(servers.subscribe, servers.active)
  const reach = useReach(list, open && online)
  const words = copy().servers
  const teams = useTeamQuery({
    key: keyOf('workspaces'),
    enabled: open && online,
    secret: true,
    read: async (api) => (await api.get<{ teams: { id: string; name: string }[] }>('/teams')).teams,
  })

  const noteOf = ({ id, origin, user }: Server, i: number) => {
    const host = origin.replace(/^https?:\/\//, '')
    const account = list.some((s) => s.id !== id && s.origin === origin)
      ? `${user.name || user.id} · ${host}`
      : host

    if (!servers.signedIn(id)) return words.signedOut(account)

    return !online || reach[i]?.data === false || reach[i]?.isError
      ? words.silent(account)
      : account
  }
  const leave = (server: Server) =>
    Alert.alert(words.leaveTitle(server.name), words.leaveNote, [
      { text: copy().common.cancel, style: 'cancel' },
      { text: words.leave, style: 'destructive', onPress: () => void servers.remove(server.id) },
    ])

  return (
    <BottomSheet open={open} title={words.change} onClose={onClose}>
      {active && online && !teams.error && !!teams.data?.length && teams.data.length > 1 && (
        <>
          <Heading>{copy().mobile.switchTeam}</Heading>
          {teams.data.map((team) => (
            <Row
              key={team.id}
              title={team.name}
              end={team.id === active.teamId ? <Icon of={Check} /> : null}
              onPress={() => {
                if (team.id === active.teamId) return
                if (outbox.hasDrafts(active.id) || hasDrafts(active.id) || newTask.hasDraft())
                  return Alert.alert(copy().mobile.pendingDrafts)
                onClose()
                servers.switchTeam(active, team)
                if (router.canDismiss()) router.dismissAll()
                router.replace('/')
              }}
            />
          ))}
          <Heading>{words.change}</Heading>
        </>
      )}
      {list.map((server, i) => (
        <Row
          key={server.id}
          lead={<Icon of={ServerIcon} className="text-secondary" />}
          title={<T className="font-medium">{server.name}</T>}
          note={noteOf(server, i)}
          end={server.id === active?.id ? <Icon of={Check} /> : null}
          label={[
            server.name,
            noteOf(server, i),
            ...(server.id === active?.id ? [words.current] : []),
          ].join(', ')}
          onPress={() => {
            onClose()
            if (servers.signedIn(server.id)) servers.activate(server.id)
            else router.push({ pathname: '/connect', params: { origin: server.origin } })
          }}
        />
      ))}
      <Row
        lead={<Icon of={Plus} />}
        title={words.add}
        end={null}
        onPress={() => {
          onClose()
          router.push('/connect')
        }}
      />
      {active && (
        <Row
          lead={<Icon of={LogOut} className="text-status-danger" />}
          title={<T className="text-status-danger">{words.leaveServer(active.name)}</T>}
          end={null}
          label={words.leaveServer(active.name)}
          onPress={() => leave(active)}
        />
      )}
    </BottomSheet>
  )
}
