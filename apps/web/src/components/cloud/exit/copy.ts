import { locale } from '../../../i18n'
import { fillText } from '../../../i18n/languages'

import { en } from './copy.en'
import { id } from './copy.id'

import type { ExitKey } from './copy.en'

/** Like `t`, for text kept beside this feature. Other locales read English. */
export const say = (key: ExitKey, vars?: Record<string, string | number>) =>
  fillText((locale === 'id' ? id : en)[key], vars)
