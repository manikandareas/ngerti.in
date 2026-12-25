// Hears what someone says and turns it into words, for as long as they hold the button.
import { getLocales } from 'expo-localization'
import { ExpoSpeechRecognitionModule as speech } from 'expo-speech-recognition'
import { Platform } from 'react-native'

/** How long letting go waits for the last words. */
const LAST_MS = 800
const LEVEL_MS = 100
/** A recognizer that ends sooner than this without a word does not work. */
const SOON_MS = 1_000
/** The loudest value the recognizer reports. Below zero nothing can be heard. */
const LOUDEST = 10
// The end of listening, not a fault.
const QUIET = ['aborted', 'no-speech', 'speech-timeout']

export type Access = 'yes' | 'ask' | 'no'
type Permission = { granted: boolean; canAskAgain: boolean }

const accessOf = ({ granted, canAskAgain }: Permission): Access =>
  granted ? 'yes' : canAskAgain ? 'ask' : 'no'

export const access = async () => accessOf(await speech.getPermissionsAsync())
export const askAccess = async () => accessOf(await speech.requestPermissionsAsync())

type Language = { lang: string; here: boolean }

let language: Promise<Language> | undefined

async function readLanguage(): Promise<Language> {
  const { languageCode, languageTag } = getLocales()[0]
  const { locales, installedLocales } = await speech.getSupportedLocales({})
  const known = languageCode === 'id' ? 'id-ID' : 'en-US'
  const lang = locales.includes(languageTag) ? languageTag : known

  return {
    lang,
    // Whether the phone can do it by itself. iOS lists every language as installed.
    here:
      Platform.OS === 'ios'
        ? speech.supportsOnDeviceRecognition()
        : installedLocales.includes(lang),
  }
}

/** Learned ahead of time, so that holding the button starts at once. */
export const prepare = (): Promise<Language> =>
  (language ??= readLanguage().catch(() => ({ lang: 'en-US', here: false })))

export type Listening = {
  /** Stops, and gives everything that was said. */
  finish: () => Promise<string>
  /** Stops at once. Gives what was heard so far. */
  cancel: () => string
}

export function listen(
  /** Names it should expect to hear. */
  names: string[],
  on: {
    start: () => void
    text: (text: string) => void
    /** How loud it is, from 0 to 1. */
    level: (level: number) => void
    /** It cannot go on. `text` is what it heard until then. */
    broken: (text: string) => void
  },
): Listening {
  const said: string[] = []
  let now = ''
  let left = false
  let ended = false
  let chosen: Language | undefined
  let again = false
  let heard = false
  let began = 0
  let onEnd: (() => void) | undefined
  const text = () => [...said, now].join(' ').replace(/\s+/g, ' ').trim()

  const subscriptions = [
    speech.addListener('start', () => on.start()),
    speech.addListener('result', ({ isFinal, results }) => {
      const words = results[0]?.transcript ?? ''

      heard ||= words !== ''
      // A pause ends one piece; the next one starts from nothing.
      if (isFinal) said.push(words || now)
      now = isFinal ? '' : words
      if (!left) on.text(text())
    }),
    speech.addListener('volumechange', ({ value }) =>
      on.level(Math.min(1, Math.max(0, value / LOUDEST))),
    ),
    speech.addListener('error', ({ error }) => {
      if (left || QUIET.includes(error)) return
      // The phone says it can do this by itself before it has what it needs for the language.
      if (chosen?.here && !text()) {
        chosen = { ...chosen, here: false }
        // The next hold does not lose its first words to the same try.
        language = Promise.resolve(chosen)
        again = true

        return
      }
      left = true
      on.broken(text())
    }),
    speech.addListener('end', end),
  ]

  /** Music that played before goes on. */
  function release(): void {
    try {
      speech.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true })
    } catch {
      // Something else uses the sound by now, and it keeps it.
    }
  }

  function start(): void {
    heard = false
    began = Date.now()
    speech.start({
      lang: chosen?.lang,
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      contextualStrings: names,
      requiresOnDeviceRecognition: chosen?.here,
      volumeChangeEventOptions: { enabled: true, intervalMillis: LEVEL_MS },
    })
  }

  function end(): void {
    if (ended) return
    // The system ends a long talk or a silence by itself, while the finger is still down.
    if (!left && (again || heard || Date.now() - began > SOON_MS)) {
      again = false
      said.push(now)
      now = ''

      return start()
    }
    if (!left) on.broken(text())
    left = true
    ended = true
    for (const subscription of subscriptions) subscription.remove()
    release()
    onEnd?.()
  }

  void prepare().then((language) => {
    if (left || ended) return end()
    chosen = language
    start()
  })

  return {
    async finish() {
      left = true
      if (!ended) {
        const stopped = new Promise<void>((resolve) => {
          onEnd = resolve
        })
        const late = setTimeout(() => {
          speech.abort()
          end()
        }, LAST_MS)

        speech.stop()
        await stopped
        clearTimeout(late)
      }

      return text()
    },
    cancel() {
      left = true
      if (!ended) speech.abort()

      return text()
    },
  }
}
