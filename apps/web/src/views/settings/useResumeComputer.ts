import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'

export function useResumeComputer(teamId?: string) {
  const [waking, setWaking] = useState(false)
  const resume = async (deviceId: string, refresh: () => void) => {
    if (!teamId || waking) return
    setWaking(true)
    try {
      await api.boxResume(deviceId, teamId)
      refresh()
      window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    } catch (error) {
      toast.apiError(t('Could not resume computer'), error)
    } finally {
      setWaking(false)
    }
  }

  return { waking, resume }
}
