import { Blocks } from 'lucide-react'

import { t } from '../../i18n'
import { showBotAccess } from '../../lib/botDetailsPanel'
import { Composer } from '../agent/panel/Composer'
import { composerDraftKey } from '../agent/panel/composerDrafts'
import { Button } from '../ui/button'

import { ReplyingBanner } from './channelParts'
import { ChiefIntroduction } from './ChiefIntroduction'

import type { ChannelPaneModel } from './useChannelPane.ts'
import type { ProactiveSettings } from '../../api/proactive'

function BotToolsButton() {
  return (
    <Button
      variant="plain"
      className="flex size-8 items-center justify-center rounded-full text-secondary hover:bg-state-hover hover:text-main"
      aria-label={t('Tools')}
      title={t('Tools')}
      onClick={showBotAccess}
    >
      <Blocks className="size-4" strokeWidth={1.8} />
    </Button>
  )
}

function noStop() {
  // The composer needs a handler, but a chat has no run of its own and never shows Stop.
}

/** Where the viewer writes, or first chooses the account a new Bot runs on. */
export function ChannelComposer({
  channelPane,
  offer,
  choosing,
  setSwitching,
}: {
  channelPane: ChannelPaneModel
  /** Ngertiin AI, selected for a Bot that has not started yet. */
  offer: ProactiveSettings['managedOffer']
  /** The viewer is choosing another account than the one on offer. */
  choosing: boolean
  setSwitching: (selectionId?: string) => void
}) {
  const {
    teamId,
    channelId,
    user,
    visible,
    detail,
    agents,
    restore,
    setRestore,
    replying,
    setReplying,
    setComposer,
    dropRef,
    title,
    bot,
    botOwned,
    controls,
    chief,
    needsRuntime,
    send,
  } = channelPane

  return (
    // Inset past the faces on both sides, so the reply bar and the composer
    // line up with the bubbles: a face and its gap (2.375rem) on each side.
    <div
      ref={setComposer}
      className={offer ? 'relative px-2 sm:px-[2.375rem]' : 'relative px-[2.375rem]'}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && replying && !event.defaultPrevented) setReplying(null)
      }}
    >
      {needsRuntime && chief && (!offer || choosing) ? (
        visible && (
          <>
            {choosing && (
              <Button variant="ghost" size="sm" onClick={() => setSwitching()}>
                {t('Cancel')}
              </Button>
            )}
            <ChiefIntroduction teamId={teamId} settings={chief} onStarted={() => setSwitching()} />
          </>
        )
      ) : (
        <>
          {replying && <ReplyingBanner reply={replying} onCancel={() => setReplying(null)} />}
          <Composer
            variant={bot ? 'bot' : 'compact'}
            managedOffer={offer}
            onChangeAccount={offer ? () => setSwitching(offer.selectionId) : undefined}
            onSend={send}
            onStop={noStop}
            readOnly={detail?.readOnly === true}
            pendingSeed={restore}
            onSeedConsumed={() => setRestore(null)}
            draftKey={composerDraftKey(teamId, channelId)}
            dropRegisterRef={dropRef}
            mentionScope={{
              teamId,
              sessionId: channelId,
              only: { agentIds: agents.map((agent) => agent.sessionId), selfId: user.id },
            }}
            placeholder={t('Message {name}', { name: title })}
            setupAction={bot && botOwned ? <BotToolsButton /> : undefined}
            {...controls}
          />
        </>
      )}
    </div>
  )
}
