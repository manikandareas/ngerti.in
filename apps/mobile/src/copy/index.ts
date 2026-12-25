import { getLocales } from 'expo-localization'

import { en } from './en'
import { id } from './id'

// iOS and Android restart the app when its language changes, so one read is enough.
const words = getLocales()[0]?.languageCode === 'id' ? id : en

export const copy = () => words
