import { copy } from '../../copy'

import type { Decision } from './decisions'

/** A runtime names its tool, not what it asks for, so the app puts the question itself. */
export function titleOf({ source, title, permission, signIn }: Decision): string {
  const words = copy().deck

  if (signIn) return words.signIn(signIn.origin.replace(/^https?:\/\//, ''))
  if (permission)
    return permission.kind === 'execute' && permission.command
      ? words.run
      : words.use(permission.title)
  if (source === 'other' && !title) return words.needsChat

  return title
}
