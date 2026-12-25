import { screens } from './catalog'

import type { Os } from './store'

export type View = { screen: string; os: Os; dark: boolean; offline: boolean; wall: boolean }
// The framed phone, bezel included.
export const FRAME = { w: 417, h: 876 }

export function read(): View {
  const params = new URLSearchParams(location.search)
  const screen = params.get('screen')

  return {
    screen: screens.some((item) => item.key === screen) ? (screen ?? '') : screens[0].key,
    os: params.get('os') === 'android' ? 'android' : 'ios',
    dark: params.get('theme') === 'ink',
    offline: params.has('offline'),
    wall: params.has('wall'),
  }
}

export function save(view: View) {
  const params = new URLSearchParams({ screen: view.screen, os: view.os })

  if (view.dark) params.set('theme', 'ink')
  if (view.offline) params.set('offline', '1')
  if (view.wall) params.set('wall', '1')
  history.replaceState(null, '', `?${params.toString()}`)
}
