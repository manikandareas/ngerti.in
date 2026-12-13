import { createContext, useContext, useLayoutEffect, useState } from 'react'

export const ChatRowContext = createContext<string | null>(null)
const states = new Map<string, boolean | null>()

export function useRowDisclosure<T extends boolean | null>(id: string, initial: T) {
  const row = useContext(ChatRowContext)
  const key = row === null ? null : JSON.stringify([row, id])
  const [open, setOpen] = useState<T>(() =>
    key !== null && states.has(key) ? (states.get(key) as T) : initial,
  )

  useLayoutEffect(() => {
    if (key === null) return
    states.delete(key)
    states.set(key, open)
    if (states.size > 1000) states.delete(states.keys().next().value!)
  }, [key, open])

  return [open, setOpen] as const
}
