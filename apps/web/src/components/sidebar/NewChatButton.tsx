import { Bot, Network, Plus, Users } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { locale, t } from '../../i18n'
import { receiveAgentAvatars } from '../../lib/agentAvatarChoices'
import { usable } from '../../lib/agentName'
import { botAvatarName, newPixelAvatarId } from '../../lib/botAvatars'
import { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import { BotIdentityFields, BotRoleSwitch } from '../agent/BotIdentityFields'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'
import { createBotChannel } from '../channels/botChannel'
import { BotImportDialog } from '../channels/BotImportDialog'
import { markChannel } from '../channels/channelKind'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'

import { BotStartIntro } from './BotStartIntro'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'

/** "+" on Bots: a new Bot, with the face and name picked here, or a new group chat. */
export function NewChatButton({
  teamId,
  onCreated,
  empty = false,
  visible = true,
  firstBot = false,
}: {
  teamId: string
  empty?: boolean
  visible?: boolean
  firstBot?: boolean
  onCreated: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const created = (sessionId: string) => {
    setOpen(false)
    onCreated(sessionId)
  }

  return (
    <>
      {empty ? (
        <BotStartIntro
          firstBot={firstBot}
          visible={visible}
          onCreate={() => setOpen(true)}
          onImport={() => setImportOpen(true)}
        />
      ) : (
        <Menu>
          <MenuTrigger
            aria-label={t('New')}
            title={t('New')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className="ml-auto inline-flex h-5 w-5 items-center justify-center rounded text-tertiary hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </MenuTrigger>
          <MenuContent>
            <MenuItem icon={<Bot className="size-3.5" />} onClick={() => setOpen(true)}>
              {t('New Bot')}
            </MenuItem>
            <MenuItem
              icon={<Users className="size-3.5" />}
              onClick={() => {
                // An empty chat of the viewer's own: people and Bots join it from Share.
                api.agentCreateChannel(teamId, true).then(
                  ({ sessionId }) => {
                    markChannel(sessionId)
                    onCreated(sessionId)
                  },
                  (error: unknown) => toast.apiError(t('Could not create the group chat'), error),
                )
              }}
            >
              {t('New Group Chat')}
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
      {open && (
        <Modal
          open
          title={connecting ? t('Connect a runtime') : t('New Bot')}
          appearance="prompt"
          width={connecting ? 600 : 460}
          onClose={() => (connecting ? setConnecting(false) : setOpen(false))}
        >
          <div className="titlebar-no-drag">
            {connecting && (
              <div className="space-y-4 px-5 pt-3 pb-5">
                <LocalAgentSetupCards
                  teamId={teamId}
                  onCloud={() => {
                    setConnecting(false)
                    setOpen(false)
                  }}
                />
                <div className="flex justify-end">
                  <Button variant="secondary" onClick={() => setConnecting(false)}>
                    {t('Back')}
                  </Button>
                </div>
              </div>
            )}
            <div hidden={connecting}>
              <NewBotForm
                teamId={teamId}
                onCreated={created}
                onNeedRuntime={() => setConnecting(true)}
                onClose={() => setOpen(false)}
                onImport={() => {
                  setOpen(false)
                  setImportOpen(true)
                }}
              />
            </div>
          </div>
        </Modal>
      )}
      {importOpen && (
        <BotImportDialog teamId={teamId} onClose={() => setImportOpen(false)} onOpen={onCreated} />
      )}
    </>
  )
}

/** Pick a face, type a name, and the Bot exists with exactly those. */
function NewBotForm({
  teamId,
  onCreated,
  onNeedRuntime,
  onClose,
  onImport,
}: {
  teamId: string
  onCreated: (sessionId: string) => void
  onNeedRuntime: () => void
  onClose: () => void
  onImport: () => void
}) {
  // The face a new Bot would get anyway, until another is picked.
  const [avatar, setAvatar] = useState(() => newPixelAvatarId(crypto.randomUUID()))
  const [background, setBackground] = useState<BotAvatarBackground>('none')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [coordinate, setCoordinate] = useState(false)
  const [chief, setChief] = useState(false)
  const [createdBot, setCreatedBot] = useState<{
    sessionId: string
    title: string
    avatar: string
  } | null>(null)
  const channel = useRef<string | null>(null)
  const creating = useRef(false)
  // The Bot runs where a new chat would, so it is ready the moment it opens.
  const {
    newConversationRuntime: runtime,
    runtimeInstancesLoading: loading,
    runtimeInstancesError: runtimeError,
  } = useNewConversationRuntime(teamId)

  async function create() {
    const title = name.trim()

    if (!title || creating.current || loading) return
    if (runtimeError) {
      toast.apiError(t('Could not load runtimes'), runtimeError)

      return
    }
    if (!runtime || !usable(runtime) || runtime.deletion) {
      onNeedRuntime()

      return
    }
    creating.current = true
    setBusy(true)
    try {
      const startedAt = Date.now()
      const bot =
        createdBot ??
        (await api.agentCreateBot(teamId, {
          onboarding: true,
          locale,
          ...(coordinate || chief ? { starter: 'coordinate' as const } : {}),
          ...(chief ? { isChiefOfStaff: true } : {}),
          title,
          avatar: botAvatarName(avatar),
          ...(background === 'none' ? {} : { background }),
          ...(runtime
            ? { runtimeId: runtime.id, agentRuntime: runtime.provider, runtimeLabel: runtime.label }
            : {}),
        }))

      setCreatedBot(bot)
      receiveAgentAvatars([bot], startedAt)
      // A Bot is talked to in its own chat: a channel with the Bot in it.
      channel.current ??= await createBotChannel(teamId, bot.sessionId)
      await api.agentStartBotOnboarding(bot.sessionId, teamId, channel.current)
      onCreated(channel.current)
    } catch (error) {
      toast.apiError(t('Could not finish setting up the Bot. Retry to continue.'), error)
      setBusy(false)
    } finally {
      creating.current = false
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <BotIdentityFields
        name={name}
        onNameChange={setName}
        avatar={avatar}
        onAvatarChange={setAvatar}
        background={background}
        onBackgroundChange={setBackground}
        busy={busy}
        chief={chief}
        onChiefChange={setChief}
        onClose={onClose}
        onImport={onImport}
        identityLocked={!!createdBot}
        disabled={loading}
        submitLabel={createdBot ? t('Retry setup') : t('Create')}
      >
        <BotRoleSwitch
          icon={<Network className="size-4" />}
          label={t('Help me coordinate work')}
          description={t('Breaks down tasks, delegates, and follows up.')}
          checked={coordinate || chief}
          onChange={setCoordinate}
          disabled={busy || !!createdBot || chief}
        />
      </BotIdentityFields>
    </form>
  )
}
