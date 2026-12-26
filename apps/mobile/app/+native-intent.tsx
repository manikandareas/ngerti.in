import { parsePairLink } from '../src/features/connect/pair-link'

/** A pairing link carries its secret after `#`, which a route would drop. */
export function redirectSystemPath({ path }: { path: string }) {
  if (/^ngertiin:\/\/expo-sharing\/?(?:[?#]|$)/i.test(path)) return `/share?at=${Date.now()}`
  // Android delivers this intent to both Linking and the browser auth session.
  if (/^ngertiin:\/\/google-callback\/?(?:[?#]|$)/i.test(path)) return null

  return parsePairLink(path) ? `/connect?link=${encodeURIComponent(path)}` : path
}
