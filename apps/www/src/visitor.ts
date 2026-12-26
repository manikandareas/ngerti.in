import { waitlist } from './links'

function browserId() {
  const key = 'ngertiin-visitor'
  try {
    if (
      navigator.doNotTrack === '1' ||
      ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)
    ) {
      localStorage.removeItem(key)
      return
    }
    const [stored, lastSeen] = (localStorage.getItem(key) ?? '').split('|')
    const now = Date.now()
    const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      stored ?? '',
    )
    const id = valid && now - Number(lastSeen) < 30 * 86400_000 ? stored : crypto.randomUUID()
    localStorage.setItem(key, id + '|' + now)
    return id
  } catch {
    // Private browsing and disabled storage must not block the waitlist.
  }
}

export const visitorId = browserId()

async function visit(id: string) {
  const send = () =>
    fetch(waitlist + '/visit', {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: id }),
      keepalive: true,
    })
  // A cold rate limiter may be briefly unavailable. Never retry a rejected quota.
  if ((await send()).status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await send()
  }
}

if (visitorId) void visit(visitorId).catch(() => {})
