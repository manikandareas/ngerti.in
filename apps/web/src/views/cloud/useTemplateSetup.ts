import { useState } from 'react'

import { api, parseAtlasError } from '../../api'
import { useNewConversationRuntime } from '../../components/agent/panel/useNewConversationRuntime'
import { useBotCredentials } from '../../components/channels/useBotCredentials'
import { t } from '../../i18n'
import { usable } from '../../lib/agentName'
import { previewWorkspaceBotImport } from '../../workspace-bot-import'

import { skills } from './catalogContent'
import { templateBundle } from './templateBundle'

import type { BotTemplate } from './catalogContent'
import type { BotImportPreview, BotImportTarget } from '../../api/bot-import-types'

export function useTemplateSetup(teamId: string, bot: BotTemplate, onSkillsChanged: () => void) {
  const skill = skills.find((entry) => entry.slug === bot.skill)!
  const [name, setName] = useState(bot.name)
  const [instructions, setInstructions] = useState(bot.instructions)
  const [avatar, setAvatar] = useState(bot.avatar)
  const [editing, setEditing] = useState(false)
  const [runtimeId, setRuntimeId] = useState<string>()
  const [pending, setPending] = useState<{ target: BotImportTarget; id: string }>()
  const [result, setResult] = useState<BotImportPreview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { runtimeInstances, newConversationAgent, runtimeInstancesLoading } =
    useNewConversationRuntime(teamId)
  const available = runtimeInstances.filter((instance) => usable(instance) && !instance.starting)
  const selected = available.find((entry) => entry.id === (runtimeId ?? newConversationAgent?.id))
  const item = result?.items.find((row) => row.kind === 'bot' && row.state === 'applied')
  const access = useBotCredentials(teamId, item?.sessionId)

  async function create() {
    if (busy || item || (!pending && !selected)) return
    setBusy(true)
    setError('')
    try {
      let batch = pending

      if (!batch && selected) {
        const target = { teamId, runtimeId: selected.id, agentRuntime: selected.provider }
        const file = templateBundle(bot, skill, name.trim(), instructions.trim(), avatar)
        const preview = await previewWorkspaceBotImport(target, file)

        batch = { target, id: preview.id }
        setPending(batch)
        if (preview.running || preview.items.some((row) => row.state === 'applied')) {
          onSkillsChanged()
          setResult(preview)

          return
        }
      }
      if (!batch) return
      const response = result?.running
        ? await api.agentGetBotImportStatus(batch.target, batch.id)
        : await api.agentApplyBotImport(batch.target, batch.id, {
            botKeys: [bot.slug],
            chatKeys: [],
            enableSchedules: false,
            scheduleActivationConfirmed: false,
          })

      onSkillsChanged()
      setResult(response)
      const failed = response.items.find((row) => row.state === 'failed')

      if (failed) setError(failed.error || t('Setup could not finish. Retry to continue.'))
    } catch (cause) {
      setError(parseAtlasError(cause).message)
    } finally {
      setBusy(false)
    }
  }

  return {
    skill,
    name,
    setName,
    instructions,
    setInstructions,
    avatar,
    setAvatar,
    editing,
    setEditing,
    setRuntimeId,
    pending,
    result,
    busy,
    error,
    runtimeInstancesLoading,
    available,
    selected,
    item,
    access,
    create,
  }
}
