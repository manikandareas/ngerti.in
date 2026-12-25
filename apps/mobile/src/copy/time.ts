import { getCalendars, getLocales } from 'expo-localization'

import { copy } from './index'

const DAY_MS = 24 * 60 * 60 * 1000
const [locale] = getLocales()
const language = locale?.languageCode === 'id' ? 'id-ID' : (locale?.languageTag ?? 'en')
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat(language, options)

  return (at: Date | number) => formatter.format(at)
}

// What the phone is set to, whatever its language usually does.
const [{ uses24hourClock: whole }] = getCalendars()

/** 14.02, or 2:02 PM */
export const clock = format({
  hour: whole === false ? 'numeric' : '2-digit',
  minute: '2-digit',
  hourCycle: whole === null ? undefined : whole ? 'h23' : 'h12',
})
const weekday = format({ weekday: 'long' })

/** Jum */
export const short = format({ weekday: 'short' })
const date = format({ day: 'numeric', month: 'short' })

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** Whole days from `now` to `at` on the calendar: 0 is today, 1 is tomorrow. */
export const daysTo = (at: number, now: number) =>
  Math.round((midnight(at) - midnight(now)) / DAY_MS)

/** The day in as few letters as are clear: a weekday within a week, else a date. */
export const day = (at: number, now: number) =>
  Math.abs(daysTo(at, now)) < 7 ? weekday(at) : date(at)

/** 2:14, or 1:02:14 */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const two = (n: number) => String(n).padStart(2, '0')

  return h ? `${String(h)}:${two(m)}:${two(s)}` : `${String(m)}:${two(s)}`
}

/** "jam 16.00", "besok jam 09.00", "Senin jam 09.00" */
export function when(at: number, now: number): string {
  const words = copy().time
  const days = daysTo(at, now)

  if (days === 0) return words.today(clock(at))

  return days === 1 ? words.tomorrow(clock(at)) : words.later(day(at, now), clock(at))
}

/** For a row in a list: the time today, "Kemarin", a weekday within a week, else the date. */
export function ago(at: number, now: number): string {
  const days = daysTo(at, now)

  if (days >= 0) return clock(at)

  return days === -1 ? copy().chats.yesterday : day(at, now)
}
