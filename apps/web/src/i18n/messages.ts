import es from './locales/es.json' with { type: 'json' }
import id from './locales/id.json' with { type: 'json' }
import ja from './locales/ja.json' with { type: 'json' }
import ko from './locales/ko.json' with { type: 'json' }
import th from './locales/th.json' with { type: 'json' }
import zhCN from './locales/zh-CN.json' with { type: 'json' }
import zhTW from './locales/zh-TW.json' with { type: 'json' }

import type { Locale } from './languages.ts'
import type { Messages } from './index.ts'

/** Every dictionary at once, for tests and galleries. The app loads only the one in use. */
export const MESSAGES: Record<Exclude<Locale, 'en'>, Messages> = {
  'zh-TW': zhTW,
  'zh-CN': zhCN,
  ja,
  ko,
  th,
  id,
  es,
}
