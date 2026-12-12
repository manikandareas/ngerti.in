import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { t } from '../../i18n'
import {
  pickAgentAvatar,
  useAgentAvatarBackground,
  useAgentAvatarPick,
} from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { botAvatarFile, botAvatarName } from '../../lib/botAvatars'
import { announceChatTitle } from '../../lib/chatTitleEvents'
import { BotIdentityFields } from '../agent/BotIdentityFields'
import { applyChange } from '../channels/agentChanges'
import { Modal } from '../Modal'
import { setListedChiefOfStaff, useAgentSessions } from '../sidebar/agentSessions'
import { toast } from '../ui/toast'

export function EditBotDialog({
  sessionId,
  teamId,
  title,
  onClose,
}: {
  sessionId: string
  teamId: string
  title: string
  onClose: () => void
}) {
  const client = useQueryClient()
  const pick = useAgentAvatarPick(sessionId)
  const listed = useAgentSessions(teamId).data?.find((row) => row.sessionId === sessionId)
  const stored = useAgentAvatarBackground(sessionId) ?? listed?.avatarBackground ?? 'none'
  const photo = trustedAvatarURL(pick)
  const [name, setName] = useState(title)
  const [avatar, setAvatar] = useState(() => (photo ? undefined : botAvatarFile(sessionId, pick)))
  const [background, setBackground] = useState(stored)
  const [chief, setChief] = useState<{ was: boolean; now: boolean }>()
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    let active = true

    api.agentGetConversation(sessionId, teamId, { messages: 'omit', runtimeState: 'omit' }).then(
      (conversation) => {
        const on = conversation.isChiefOfStaff === true

        if (active) setChief({ was: on, now: on })
      },
      (error: unknown) => {
        if (active) toast.apiError('Could not load Bot settings', error)
      },
    )

    return () => {
      active = false
    }
  }, [sessionId, teamId])

  async function save() {
    const next = name.trim()

    if (!next || inFlight.current) return
    inFlight.current = true
    setSaving(true)
    try {
      if (next !== title) {
        const result = await api.agentRenameConversation(sessionId, next, teamId)

        announceChatTitle({ sessionId, teamId, title: result.title })
      }
      const face = avatar && botAvatarName(avatar)

      // The face and its tint save in one call, so a new tint alone is saved too.
      if (face && (face !== pick || background !== stored))
        await pickAgentAvatar(
          sessionId,
          face,
          () => api.agentSetConversationAvatar(sessionId, face, teamId, background),
          background,
        )
      if (chief && chief.now !== chief.was) {
        await api.agentSetChiefOfStaff(sessionId, teamId, chief.now)
        await setListedChiefOfStaff(client, teamId, sessionId, chief.now)
      }
      applyChange(client, { teamId, sessionId })
      onClose()
    } catch (error) {
      toast.apiError('Could not save the Bot', error)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <Modal open title="Edit Bot" appearance="prompt" width={460} onClose={onClose}>
      <form
        className="titlebar-no-drag"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <BotIdentityFields
          name={name}
          onNameChange={setName}
          avatar={avatar}
          onAvatarChange={setAvatar}
          background={background}
          onBackgroundChange={setBackground}
          photo={photo}
          busy={saving}
          chief={chief?.now}
          onChiefChange={(now) => setChief((was) => was && { ...was, now })}
          onClose={onClose}
          submitLabel={saving ? t('Saving…') : t('Save')}
        />
      </form>
    </Modal>
  )
}
