import { Bot, Plus, Users, SquarePen } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { locale, t } from '../../i18n'
import { receiveAgentAvatars } from '../../lib/agentAvatarChoices'
import { botAvatarName, newPixelAvatarId } from '../../lib/botAvatars'
import { comboText } from '../../lib/platform'
import { FirstChatRuntimeSelect } from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { BotIdentityFields } from '../agent/BotIdentityFields'
import { createBotChannel } from '../channels/botChannel'
import { BotImportDialog } from '../channels/BotImportDialog'
import { markChannel } from '../channels/channelKind'
import { inviteAfterCreation } from '../channels/newGroup'
import { useBotDestination } from '../runtime/useBotDestination'
import { Button } from '../ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'

import { BotStartIntro } from './BotStartIntro'
import { NewBotModal } from './NewBotModal'

import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'

/** The shared New menu and first Bot entry point. */
export function NewChatButton({
  teamId,
  onCreated,
  onNewTask,
  empty = false,
  visible = true,
  firstBot = false,
}: {
  teamId: string
  onNewTask?: () => void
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
        <BotStartIntro firstBot={firstBot} visible={visible} onCreate={() => setOpen(true)} />
      ) : (
        <Menu>
          <MenuTrigger
            aria-label={t('New')}
            title={t('New')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className={
              onNewTask
                ? 'grid size-9 cursor-pointer place-items-center rounded-full border border-line-control/80 bg-state-hover text-primary hover:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus data-[popup-open]:bg-state-selected'
                : 'ml-auto inline-flex h-5 w-5 items-center justify-center rounded text-tertiary hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary'
            }
          >
            <Plus size={onNewTask ? 21 : 14} strokeWidth={onNewTask ? 1.75 : 2} />
          </MenuTrigger>
          <MenuContent align="end">
            {onNewTask && (
              <MenuItem
                icon={<SquarePen className="size-3.5" />}
                hint={workspaceDesktopBridge() ? comboText('mod+n') : undefined}
                onClick={onNewTask}
              >
                {t('New task')}
              </MenuItem>
            )}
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
                    inviteAfterCreation(sessionId)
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
        <NewBotModal
          scene={connecting ? 'computer' : 'hello'}
          open
          title={connecting ? t('Connect account') : t('New Bot')}
          width={connecting ? 600 : 460}
          onClose={() => (connecting ? setConnecting(false) : setOpen(false))}
        >
          <div className="titlebar-no-drag">
            {connecting && (
              <div className="space-y-4 px-5 pt-3 pb-5">
                <LocalAgentSetupCards teamId={teamId} onCloud={() => setConnecting(false)} />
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
        </NewBotModal>
      )}
      {importOpen && (
        <BotImportDialog teamId={teamId} onClose={() => setImportOpen(false)} onOpen={onCreated} />
      )}
    </>
  )
}

/** Pick a face, type a name, and the Bot exists with exactly those. */
export function NewBotForm({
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
  onImport?: () => void
}) {
  // The face a new Bot would get anyway, until another is picked.
  const [avatar, setAvatar] = useState(() => newPixelAvatarId(crypto.randomUUID()))
  const [background, setBackground] = useState<BotAvatarBackground>('none')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [createdBot, setCreatedBot] = useState<{
    sessionId: string
    title: string
    avatar: string
  } | null>(null)
  const channel = useRef<string | null>(null)
  const creating = useRef(false)
  const {
    accounts,
    selected: runtime,
    select,
    loading,
    error: runtimeError,
  } = useBotDestination(teamId, true)

  async function create() {
    const title = name.trim()

    if (!title || creating.current || loading) return
    if (runtimeError && !createdBot) {
      toast.apiError(t('Could not load runtimes'), runtimeError)

      return
    }
    if (!runtime && !createdBot) {
      if (accounts.length) toast.error(t('Choose account'))
      else onNeedRuntime()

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
          title,
          avatar: botAvatarName(avatar),
          ...(background === 'none' ? {} : { background }),
          ...(runtime && {
            runtimeId: runtime.apiKeyOf?.runtimeId ?? runtime.id,
            ...(runtime.apiKeyOf ? { providerConnectionId: runtime.apiKeyOf.connectionId } : {}),
            agentRuntime: runtime.provider,
            runtimeLabel: runtime.label,
          }),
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
        onClose={onClose}
        onImport={onImport}
        identityLocked={Boolean(createdBot)}
        compact
        accountPicker={
          !createdBot &&
          accounts.length > 0 && (
            <FirstChatRuntimeSelect
              runtimes={accounts}
              active={runtime}
              onValueChange={select}
              disabled={busy || loading}
            />
          )
        }
        disabled={loading || Boolean(!createdBot && accounts.length && !runtime)}
        submitLabel={
          createdBot
            ? t('Retry setup')
            : !runtime && !accounts.length && !runtimeError && !loading
              ? t('Connect account')
              : t('Create')
        }
      />
    </form>
  )
}
