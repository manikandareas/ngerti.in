import type { Server } from '../api/servers'

export type Milestone = { server: Server; firstMessage?: string }
let notify: ((step: Milestone) => void) | undefined

/** Delivery stays independent of permissions and notification services. */
export function afterDelivery(step: Milestone) {
  notify?.(step)
}

export function onDelivery(listener: (step: Milestone) => void) {
  notify = listener

  return () => {
    if (notify === listener) notify = undefined
  }
}
