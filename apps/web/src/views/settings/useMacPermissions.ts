import { useCallback, useEffect, useRef, useState } from 'react'

import { workspaceDesktopBridge } from '../../workspace-oauth'

type Permission = 'screen' | 'accessibility'
type Action = Permission | 'status' | `settings-${Permission}`
const requested = new Set<Permission>()

export function useMacPermissions() {
  const check = workspaceDesktopBridge()?.macPermissions
  const [grants, setGrants] = useState<Record<Permission, boolean>>()
  const [pending, setPending] = useState<Action>()
  const [failed, setFailed] = useState(false)
  const checking = useRef(false)
  const refresh = useCallback(
    async (action: Action = 'status') => {
      if (!check || checking.current) return
      checking.current = true
      setPending(action)
      try {
        const next = await check(action)

        if (action === 'screen' || action === 'accessibility') requested.add(action)
        setGrants(next)
        setFailed(false)

        return next
      } catch {
        setFailed(true)
        setGrants(undefined)
      } finally {
        checking.current = false
        setPending(undefined)
      }
    },
    [check],
  )

  useEffect(() => {
    const update = () => void refresh()

    update()
    window.addEventListener('focus', update)

    return () => window.removeEventListener('focus', update)
  }, [refresh])

  return { grants, pending, failed, refresh, requested }
}
