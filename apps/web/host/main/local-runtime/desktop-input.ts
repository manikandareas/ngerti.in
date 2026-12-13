// One tunnel holder serves a Computer. A Mac has one physical screen. Each Linux
// display has its own input and its own agent-side control file.
export const MAC_SCREEN = 'mac'
type Owner = string | object
const displays = new Map<string, { owner: Owner; active: number }>()

/** A viewer owns input per connection. A Computer Use session queues its calls internally. */
export function claimDesktopInput(display: string, owner: Owner) {
  const current = displays.get(display)

  if (current && current.owner !== owner) return
  const lease = current ?? { owner, active: 0 }

  lease.active++
  displays.set(display, lease)
  let released = false

  return () => {
    if (released) return
    released = true
    if (--lease.active === 0) displays.delete(display)
  }
}
