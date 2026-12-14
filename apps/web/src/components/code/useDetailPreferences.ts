import { useState } from 'react'

import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'

const groups = ['computer', 'repository', 'tools', 'workspace'] as const

type Group = (typeof groups)[number]
type Preference = { order: Group[]; hidden: Group[] }
function readPreference(key: string): Preference {
  try {
    const value = JSON.parse(readAccountStorage(key) ?? 'null')

    if (
      Array.isArray(value?.order) &&
      Array.isArray(value?.hidden) &&
      value.order.length === groups.length &&
      groups.every((item) => value.order.includes(item))
    )
      return value
  } catch {
    /* Keep tools usable if a preference is malformed. */
  }

  return { order: [...groups], hidden: [] }
}
export function useDetailPreferences(teamId: string) {
  const key = `ngertiin.codeDetails.v1.${teamId}`
  const [customize, setCustomize] = useState(false)
  const [pref, setPref] = useState(() => readPreference(key))
  // The card and its menu have independent orders. Keep existing preferences within each.
  const card = pref.order.filter((name) => name === 'computer' || name === 'repository')
  const menu = pref.order.filter((name) => name === 'tools' || name === 'workspace')
  const change = (next: Preference) => {
    setPref(next)
    writeAccountStorage(key, JSON.stringify(next))
  }
  const move = (name: Group, delta: -1 | 1) => {
    const order: Group[] = [...card, ...menu]
    const index = order.indexOf(name)
    const next = index + delta

    if (next < 0 || next >= order.length || next < card.length !== index < card.length) return
    order.splice(index, 1)
    order.splice(next, 0, name)
    change({ ...pref, order })
  }
  const labels = {
    computer: t('Computer'),
    repository: t('Repository'),
    tools: t('Tools'),
    workspace: t('Workspace'),
  }

  return { customize, setCustomize, pref, card, menu, move, change, labels }
}
