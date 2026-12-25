import { normalizeOrigin } from '../../api/servers'

const SECRET = /^[\w-]{20,200}$/

/** What a pairing code says: `https://<server>/pair#<secret>`, or the app's own form of it. */
export function parsePairLink(text: string): { origin: string; secret: string } | null {
  try {
    const url = new URL(text.trim())
    const secret = url.hash.slice(1)
    const own = url.protocol === 'ngertiin:' && (url.host === 'pair' || url.pathname === '//pair')
    const address = own
      ? url.searchParams.get('server')
      : url.pathname === '/pair'
        ? text.trim()
        : null
    const origin = address && normalizeOrigin(address, __DEV__)

    return origin && SECRET.test(secret) ? { origin, secret } : null
  } catch {
    return null
  }
}
