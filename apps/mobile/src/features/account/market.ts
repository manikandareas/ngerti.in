// Marketplace: apps to connect and the Skills that are installed.
// The Skill and Bot template catalogue lives only in the web client, so neither is offered here.
import { useMemo } from 'react'

import { useTeamQuery } from '../../api/hooks'

import { keyOf, statusOf, teamPath, useAct } from './query'
import { may, useTeam } from './roles'

import type { Role } from './roles'
import type { Api } from '../../api/client'

// The server reads the whole directory on its first call, which can outlast a normal request.
const CATALOG_MS = 90_000

type Toolkit = { slug: string; name: string; description: string; logo: string }
/** A featured app comes back whatever is searched for, so it is matched here as the server does. */
export const matches = (
  { name, slug, description, categories = [] }: Toolkit & { categories?: { name: string }[] },
  search: string,
): boolean => {
  const text = [name, slug, description, ...categories.map((one) => one.name)]
    .join(' ')
    .toLowerCase()

  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}
type Connection = {
  id: string
  toolkit: string
  label: string
  logo: string
  scope: 'personal' | 'team'
  status: 'pending' | 'active'
  canManage?: boolean
}
type Skill = { name: string; description: string | null }
type Scope = 'personal' | 'team'

export type AppRow = {
  id: string
  name: string
  summary: string
  logo: string
  state: 'connected' | 'signIn' | 'off'
  connectionId?: string
  canManage?: boolean
  scope?: Scope
}
export type SkillRow = Skill & { id: string; scope: Scope; canRemove: boolean }

/** Connected and unfinished ones first, then the catalogue as the server ordered it. */
export function appRows(
  toolkits: readonly Toolkit[],
  connections: readonly Connection[],
  search: string,
): AppRow[] {
  const mine = new Map<string, Connection>()

  for (const row of connections)
    if (mine.get(row.toolkit)?.status !== 'active') mine.set(row.toolkit, row)

  const app = (id: string, name: string, summary: string, logo: string): AppRow => {
    const connection = mine.get(id)

    return {
      id,
      name,
      summary,
      logo,
      state: !connection ? 'off' : connection.status === 'active' ? 'connected' : 'signIn',
      ...(connection
        ? { connectionId: connection.id, scope: connection.scope, canManage: connection.canManage }
        : {}),
    }
  }
  const listed = new Map(
    toolkits.map((t) => [t.slug, app(t.slug, t.name, t.description, t.logo)] as const),
  )
  const needle = search.trim().toLowerCase()

  // A connection outside this page of the catalogue, or to the person's own server.
  for (const { toolkit, label, logo } of mine.values())
    if (!listed.has(toolkit) && label.toLowerCase().includes(needle))
      listed.set(toolkit, app(toolkit, label, '', logo))

  const rows = [...listed.values()]

  return [...rows.filter((r) => r.state !== 'off'), ...rows.filter((r) => r.state === 'off')]
}

export function skillRows(
  personal: readonly Skill[],
  team: readonly Skill[],
  role: Role | undefined,
): SkillRow[] {
  const of = (scope: Scope, skills: readonly Skill[]) =>
    skills.map(({ name, description }) => ({
      id: `${scope}/${name}`,
      name,
      description,
      scope,
      canRemove: scope === 'personal' || may(role, 'removeTeamSkill'),
    }))

  return [...of('personal', personal), ...of('team', team)]
}

/** The provider may already have completed the original sign-in. Never start another one here. */
export async function checkConnection(api: Pick<Api, 'send'>, teamId: string, id: string) {
  const row = await api.send<Connection>(
    'POST',
    `${teamPath(teamId)}/composio-connectors/${encodeURIComponent(id)}/refresh`,
  )

  return row.status === 'active'
}

export function useMarket(search = '') {
  const q = search.trim()
  const catalog = useTeamQuery({
    key: keyOf('catalog', q),
    secret: q ? true : undefined,
    // shortcut: the first 48 matches and the featured apps; `search` reaches the rest.
    read: async (api, teamId) => {
      const query = new URLSearchParams({ group: 'apps', q }).toString()
      const response = await api.raw(`${teamPath(teamId)}/composio-connectors/catalog?${query}`, {
        signal: AbortSignal.timeout(CATALOG_MS),
      })
      const { items, featured = [] } = (await response.json()) as {
        items: Toolkit[]
        featured?: Toolkit[]
      }

      const wanted = featured.filter((toolkit) => matches(toolkit, q))

      return [...wanted, ...items].map(({ slug, name, description, logo }) => ({
        slug,
        name,
        description,
        logo,
      }))
    },
  })
  const connections = useTeamQuery({
    key: keyOf('connections'),
    read: (api, teamId) =>
      api.get<{ canConnect: boolean; connections: Connection[] }>(
        `${teamPath(teamId)}/composio-connectors`,
      ),
  })
  const skills = useTeamQuery({
    key: keyOf('skills'),
    read: async (api, teamId) => {
      const read = async (scope: Scope) =>
        (await api.get<{ skills: Skill[] }>(`${teamPath(teamId)}/skills/manifest`, { scope }))
          .skills
      const [personal, team] = await Promise.all([read('personal'), read('team')])

      return { personal, team }
    },
  })
  const role = useTeam().data?.role
  const act = useAct()
  const apps = useMemo(
    () => appRows(catalog.data ?? [], connections.data?.connections ?? [], q),
    [catalog.data, connections.data, q],
  )
  const installed = useMemo(
    () => skillRows(skills.data?.personal ?? [], skills.data?.team ?? [], role),
    [skills.data, role],
  )

  return {
    apps: {
      status: statusOf(catalog, connections),
      rows: apps,
      canConnect: connections.data?.canConnect ?? false,
    },
    skills: { status: statusOf(skills), rows: installed },
    refetch: (): Promise<unknown> =>
      Promise.all([catalog.refetch(), connections.refetch(), skills.refetch()]),

    checkApp: (id: string) => act('connections', (api, teamId) => checkConnection(api, teamId, id)),

    /** Open `url` in an auth session, then call `refresh`. No `url` means nothing to sign in to. */
    async connectApp(id: string): Promise<{ url?: string; refresh: () => Promise<void> }> {
      const { connection, authorizeUrl } = await act('connections', (api, teamId) =>
        api.send<{ connection: { id: string }; authorizeUrl?: string }>(
          'POST',
          `${teamPath(teamId)}/composio-connectors`,
          { toolkit: id, scope: 'personal' },
        ),
      )

      return {
        url: authorizeUrl,
        // The provider calls nothing back: the server asks it when told to.
        refresh: () =>
          act('connections', async (api, teamId) => {
            if (authorizeUrl) await checkConnection(api, teamId, connection.id)
          }),
      }
    },

    /** `id` is a `SkillRow.id`. */
    removeSkill(id: string): Promise<void> {
      const [scope, ...name] = id.split('/')
      const query = new URLSearchParams({ scope, name: name.join('/') }).toString()

      return act('skills', (api, teamId) =>
        api.send('DELETE', `${teamPath(teamId)}/skills/skill?${query}`),
      )
    },
  }
}
