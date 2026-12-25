import { parsePairLink } from '../src/features/connect/pair-link'

/** A pairing link carries its secret after `#`, which a route would drop. */
export function redirectSystemPath({ path }: { path: string }) {
  return parsePairLink(path) ? `/connect?link=${encodeURIComponent(path)}` : path
}
