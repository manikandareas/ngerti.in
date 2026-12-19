import { t } from '../../i18n'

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
export const featuredApps = [
  {
    provider: 'github',
    slug: 'github',
    name: 'GitHub',
    summary: t('Review pull requests, track issues and explore repositories.'),
    keywords: 'git',
  },
  {
    provider: 'linear',
    slug: 'linear',
    name: 'Linear',
    summary: t('Manage projects, issues and comments.'),
  },
  {
    provider: 'gmail',
    slug: 'gmail',
    name: 'Gmail',
    summary: t('Read, draft and send your mail.'),
    keywords: 'google mail email inbox',
  },
  {
    provider: 'google-drive',
    slug: 'googledrive',
    name: 'Google Drive',
    summary: t('Find, read and save files in Google Drive.'),
    keywords: 'google docs sheets files',
  },
  {
    provider: 'google-calendar',
    slug: 'googlecalendar',
    name: 'Google Calendar',
    summary: t('Check your schedule and set up events.'),
    keywords: 'google calendar events meetings schedule',
  },
] satisfies AppEntry[]

export const instabox: AppEntry = {
  slug: 'instabox',
  name: 'instabox',
  summary: t('Manage computers for this workspace.'),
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
  const words = [app.name, app.slug, app.provider, app.summary, app.keywords]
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
