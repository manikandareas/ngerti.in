import { Alert } from 'react-native'

import { useTeamQuery } from '../../api/hooks'
import { copy } from '../../copy'
import { snack } from '../../kit/snack'
import { keyOf, teamPath, useAct } from '../account/query'

import type { Thread } from '../chat/threads'

type Favorite = { key?: string; href?: string; label: string }
type Favorites = { revision: number; entries: Favorite[] }
export function favoriteId({ key, href }: Favorite) {
  if (key?.startsWith('agent-session:')) return key.slice('agent-session:'.length)
  const path = key?.startsWith('fav-href:') ? key.slice(9) : href

  return path?.match(/^\/teams\/[^/]+\/agent\/([^/?#]+)/)?.[1]
}

export function useFavorites() {
  const act = useAct()
  const query = useTeamQuery({
    key: keyOf('favorites'),
    read: (api, id) => api.get<Favorites>(`${teamPath(id)}/favorites`),
    every: () => 30000,
  })
  const saved = query.data
  const positions = new Map(saved?.entries.map((f, i) => [favoriteId(f), i] as const))
  const position = (t: Thread) =>
    positions.get(t.id) ?? (t.bot ? positions.get(t.bot.sessionId) : undefined) ?? -1

  function manage(t: Thread) {
    if (!saved) {
      void query.refetch()
      snack.show({ text: copy().common.failed })

      return
    }
    const match = (f: Favorite) =>
      favoriteId(f) === t.id || (!!t.bot && favoriteId(f) === t.bot.sessionId)
    const pinned = saved.entries.find(match)
    const other = saved.entries.filter((f) => !match(f))
    const save = async (entries: Favorite[]) => {
      try {
        await act('favorites', (api, id) =>
          api.send('PUT', `${teamPath(id)}/favorites`, {
            entries,
            expectedRevision: saved.revision,
          }),
        )
      } catch {
        snack.show({ text: copy().common.failed })
      }
    }
    const words = copy().mobile

    Alert.alert(t.title, undefined, [
      {
        text: pinned ? words.unpin : words.pin,
        onPress: () =>
          void save(
            pinned
              ? other
              : [...other, { key: `agent-session:${t.id}`, label: t.title.slice(0, 200) }],
          ),
      },
      ...(pinned && pinned !== saved.entries[0]
        ? [{ text: words.pinFirst, onPress: () => void save([pinned, ...other]) }]
        : []),
      { text: copy().common.cancel, style: 'cancel' },
    ])
  }

  return { position, manage }
}
