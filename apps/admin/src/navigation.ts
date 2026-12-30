import { pages } from './ui'
import type { Page } from './ui'
import type { Query } from './api'

export type Route = { page: Page; query: Query; caseRef?: string }
const slug = (page: Page) => page.toLowerCase().replaceAll(/[^a-z]+/g, '-')
export const isPeople = (page: Page) => page === 'Waitlist' || page === 'Users'

export function section(page: Page, days: Query['days'] = 14): Route {
  if (page === 'Waitlist') return { page, query: { days, waitlist: { order: 'newest' } } }
  if (page === 'Users') return { page, query: { days, directory: { order: 'newest' } } }
  return { page, query: { days } }
}

export function currentSection() {
  return section(pages.find((p) => slug(p) === location.hash.slice(1)) ?? 'Waitlist')
}

// Browser history gets section names and opaque keys only. Email searches,
// case references and member selections stay in memory until sign-out.
export function createNavigation() {
  type Entry = { route: Route; position: number; scroll: number; list?: Entry }
  const routes = new Map<string, Entry>()
  const entry = () => routes.get(history.state?.key)
  history.scrollRestoration = 'manual'
  function save(route: Route, push: boolean) {
    const current = entry()
    if (push && current) current.scroll = window.scrollY
    const position = (current?.position ?? 0) + Number(push)
    const fromList = current?.route.query.waitlist || current?.route.query.directory
    const list = route.query.teamId ? (fromList && push ? current : current?.list) : undefined
    const key = (push ? undefined : history.state?.key) ?? crypto.randomUUID()
    const hash = '#' + slug(route.page)
    if (push) history.pushState({ key }, '', hash)
    else history.replaceState({ key }, '', hash)
    const scroll = push ? 0 : (current?.scroll ?? 0)
    routes.set(key, { route, position, scroll, list })
    return {
      scroll,
      back: list
        ? { label: list.route.page, open: () => history.go(list.position - position) }
        : undefined,
    }
  }
  return {
    save,
    current: () => entry()?.route ?? currentSection(),
    clear() {
      routes.clear()
      history.replaceState(null, '', location.pathname)
    },
  }
}
