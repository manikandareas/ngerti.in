export type BrowserSize = { width: number; height: number; mobile: boolean; dark: boolean }
export type BrowserPoint = { x: number; y: number }
export type BrowserRegion = BrowserPoint & { width: number; height: number }
export type BrowserInput =
  | { type: 'capture' | 'end' | 'detach' | 'back' | 'forward' | 'reload' }
  | { type: 'navigate'; url: string }
  | { type: 'handoff'; agent: boolean }
  | { type: 'history'; id: number }
  | { type: 'find'; query: string; previous: boolean }
  | ({ type: 'resize' } & BrowserSize)
  | ({ type: 'click' | 'hover' | 'pick' } & BrowserPoint)
  | ({ type: 'scroll'; dx: number; dy: number } & BrowserPoint)
  | { type: 'text'; text: string }
  | { type: 'key'; key: string; shift: boolean; control: boolean; meta: boolean; alt: boolean }
export type ProjectBrowserInit = {
  type: 'open'
  scope: string
  session: string
  team: string
  tab: string
  profile: 'private' | 'task'
}
export type BrowserLocation = { id: number; url: string }
export type BrowserFrame = {
  type: 'frame'
  recording?: boolean
  url: string
  back: boolean
  forward: boolean
  history: BrowserLocation[]
  width: number
  height: number
  sensitive: boolean
  agent: boolean
  /** JPEG, omitted for an identical frame. */
  image?: string
}
export type BrowserOutput =
  | BrowserFrame
  | { type: 'retry' | 'activity' }
  | ({ type: 'pointer'; click?: boolean } & BrowserPoint)
  | { type: 'error'; message: string }
  | { type: 'control'; agent: boolean }
  | { type: 'pick'; region: BrowserRegion; tag: string; url: string }
  | { type: 'found'; found: boolean }
  | { type: 'ready'; restored: boolean }
