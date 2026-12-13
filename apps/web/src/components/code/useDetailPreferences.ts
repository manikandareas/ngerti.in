import { useState } from 'react'
import { t } from '../../i18n'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'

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
  const key = 'ngertiin.codeDetails.v1.' + teamId
  const [customize, setCustomize] = useState(false)
  const [pref, setPref] = useState(() => readPreference(key))
  const change = (next: Preference) => {
    setPref(next)
    writeAccountStorage(key, JSON.stringify(next))
  }
  const move = (index: number, delta: number) => {
    const order = [...pref.order]
    const [row] = order.splice(index, 1)

    order.splice(index + delta, 0, row)
    change({ ...pref, order })
  }
  const labels = {
    computer: t('Computer'),
    repository: t('Repository'),
    tools: t('Tools'),
    workspace: t('Workspace'),
  }

  return { customize, setCustomize, pref, move, change, labels }
}
