// A new face for a Bot, made with the generator the web uses.
import { randomUUID } from 'expo-crypto'

import { randomPixelAvatar } from '../../../../../packages/pixel-avatar/engine'
import { encodePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'

/** Another face, as the recipe string the server keeps. */
export const shuffle = (): string => encodePixelAvatar(randomPixelAvatar(randomUUID()))
