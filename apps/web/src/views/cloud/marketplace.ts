import { t } from '../../i18n'
import { nameOf, PERSONAL_CONNECTORS } from '../settings/personalCredentials'

import type { PersonalCredentialProvider } from '../../types'

export type Connection = {
  id: string
  toolkit: string
  label: string
  logo: string
  scope: 'personal' | 'team'
  status: 'pending' | 'active'
  canManage?: boolean
  direct?: boolean
}

type Category = { id: string; name: string }
export type Toolkit = {
  slug: string
  name: string
  description: string
  logo: string
  categories: Category[]
  toolsCount: number
  noAuth: boolean
  authSchemes?: string[]
}
export type Catalog = {
  enabled: boolean
  items: Toolkit[]
  featured?: Toolkit[]
  categories: Category[]
  total: number
}
export type AppEntry = {
  slug: string
  name: string
  summary: string
  keywords?: string
  provider?: PersonalCredentialProvider
  toolkit?: Toolkit
  logo?: string
}
export const personalApps: AppEntry[] = PERSONAL_CONNECTORS.map(
  ({ provider, summary, keywords }) => ({
    provider,
    slug: provider.replaceAll('-', ''),
    name: nameOf(provider),
    summary,
    keywords,
  }),
)

export const instabox: AppEntry = {
  slug: 'instabox',
  name: 'instabox',
  summary: t('Manage cloud computers for this workspace.'),
}

export function entryFor(toolkit: Toolkit): AppEntry {
  return {
    slug: toolkit.slug,
    name: toolkit.name,
    toolkit,
    logo: toolkit.logo,
    summary: toolkit.description || toolkit.categories.map((c) => c.name).join(', '),
  }
}

export function matches(app: AppEntry, filter: string) {
  const words = [
    app.name,
    app.slug,
    app.provider,
    app.summary,
    app.keywords,
    app.provider && 'personal',
  ]
    .join(' ')
    .toLowerCase()

  return filter
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => words.includes(word))
}

export const MARKETPLACE_OPEN = 'ngertiin:open-marketplace'
export function openMarketplace(app?: string, teamId?: string) {
  window.dispatchEvent(new CustomEvent(MARKETPLACE_OPEN, { detail: { app, teamId } }))
}
