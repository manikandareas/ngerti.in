// Styles stay in the entry so the page links them and paints with its theme from the start.
import '@fortawesome/fontawesome-svg-core/styles.css'
import './index.css'

import { locale, setMessages } from './i18n'
import es from './i18n/locales/es.json?url'
import id from './i18n/locales/id.json?url'
import ja from './i18n/locales/ja.json?url'
import ko from './i18n/locales/ko.json?url'
import th from './i18n/locales/th.json?url'
import zhCN from './i18n/locales/zh-CN.json?url'
import zhTW from './i18n/locales/zh-TW.json?url'

import type { Locale, Messages } from './i18n'

// Only the selected dictionary is fetched. It is data, so the browser can
// parse it directly without compiling a JavaScript module for every string.
const dictionaries: Record<Exclude<Locale, 'en'>, string> = {
  es,
  id,
  ja,
  ko,
  th,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
}

if (locale !== 'en') {
  try {
    const response = await fetch(dictionaries[locale])

    if (!response.ok) throw new Error(`Dictionary unavailable (${String(response.status)})`)
    setMessages((await response.json()) as Messages)
  } catch (err) {
    // Without its dictionary the app still works, in English.
    console.warn('[i18n] could not load the translations', err)
  }
}

await import('./main.tsx')
