// Styles stay in the entry so the page links them and paints with its theme from the start.
import '@fortawesome/fontawesome-svg-core/styles.css'
import './index.css'
import { locale, setMessages } from './i18n'

import type { Locale, Messages } from './i18n'

// Each dictionary is a chunk of about half a megabyte, so only the one in use is fetched.
const DICTIONARIES: Record<Exclude<Locale, 'en'>, () => Promise<{ default: Messages }>> = {
  'zh-TW': () => import('./i18n/locales/zh-TW.json'),
  'zh-CN': () => import('./i18n/locales/zh-CN.json'),
  ja: () => import('./i18n/locales/ja.json'),
  ko: () => import('./i18n/locales/ko.json'),
  th: () => import('./i18n/locales/th.json'),
  id: () => import('./i18n/locales/id.json'),
  es: () => import('./i18n/locales/es.json'),
}

if (locale !== 'en') {
  try {
    setMessages((await DICTIONARIES[locale]()).default)
  } catch (err) {
    // Without its dictionary the app still works, in English.
    console.warn('[i18n] could not load the translations', err)
  }
}

await import('./main.tsx')
