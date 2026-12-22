import { Avatar, Style } from '@dicebear/core/lite'
import glass from '@dicebear/styles/glass.json' with { type: 'json' }
import notionists from '@dicebear/styles/notionists.json' with { type: 'json' }

const userStyle = new Style(notionists)
const teamStyle = new Style(glass)
const avatars = new Map<string, string>()

// Reuse the same SVG across message rows without retaining every identity forever.
export function defaultAvatar(kind: 'user' | 'team', seed: string): string {
  const key = kind + ':' + seed
  const cached = avatars.get(key)
  if (cached) return cached

  const avatar =
    kind === 'team'
      ? // Still: animating its blur kept WebKit repainting while the app was idle.
        new Avatar(teamStyle, { seed })
      : new Avatar(userStyle, {
          seed,
          backgroundColor: ['ffe3ea', 'e3edff', 'e2f5e9', 'fdf1d4', 'efe6ff'],
        })
  const uri = avatar.toDataUri()
  if (avatars.size >= 256) avatars.delete(avatars.keys().next().value!)
  avatars.set(key, uri)
  return uri
}
