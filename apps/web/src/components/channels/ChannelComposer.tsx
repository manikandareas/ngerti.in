import { Blocks, CornerUpLeft, X } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { showBotAccess } from '../../lib/botDetailsPanel'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { Composer } from '../agent/panel/Composer'
import { composerDraftKey, newChatDraftKey } from '../agent/panel/composerDrafts'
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
    pane,
    detail,
    agents,
    restore,
    setRestore,
    replying,
    setReplying,
    workReply,
    setWorkReply,
    setComposer,
    dropRef,
    title,
    bot,
    botOwned,
    controls,
    chief,
    needsRuntime,
    send,
    botPrompt,
    consumeBotPrompt,
    draftSurfaceId,
  } = channelPane
  const [accepted, setAccepted] = useState<typeof botPrompt>()
  const eligible =
    bot && visible && detail && !detail.readOnly && !replying && !workReply && !restore
  const seed = eligible && accepted === botPrompt ? botPrompt : undefined
  const focusOnOpen =
    visible &&
    (pane?.active ?? true) &&
    !needsRuntime &&
    !botPrompt &&
    Boolean(workspaceDesktopBridge())

  return (
    // Inset past the faces on both sides, so the reply bar and the composer
    // line up with the bubbles: a face and its gap (2.375rem) on each side.
    <div
      ref={setComposer}
      className={offer ? 'relative px-2 sm:px-[2.375rem]' : 'relative px-[2.375rem]'}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          if (replying) setReplying(null)
          if (workReply) setWorkReply(null)
        }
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
          {eligible && botPrompt && !seed && (
            <div className="mb-1 flex max-w-full items-center gap-2 rounded-lg bg-state-hover py-1 pr-1 pl-2.5 text-xs text-secondary">
              <span className="min-w-0 flex-1 truncate">{botPrompt.text}</span>
              <button
                type="button"
                className="max-w-[65%] truncate text-link hover:underline"
                onClick={() => setAccepted(botPrompt)}
              >
                {t('Add to draft for {name}', { name: title })}
              </button>
              <button
                type="button"
                className="shrink-0 rounded-md p-1 hover:bg-state-selected"
                onClick={consumeBotPrompt}
                aria-label={t('Dismiss')}
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
          {workReply && (
            <div className="mb-1 flex w-fit max-w-full items-center gap-1.5 rounded-lg bg-state-hover py-1 pr-1 pl-2.5 text-xs text-secondary">
              <CornerUpLeft className="size-3.5 shrink-0 text-link" />
              <span className="truncate">{workReply.title}</span>
              <button
                type="button"
                aria-label={t('Remove Task reference')}
                onClick={() => setWorkReply(null)}
                className="shrink-0 rounded-md p-1 hover:bg-state-selected focus-visible:ring-2 focus-visible:ring-line-focus"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
          {replying && <ReplyingBanner reply={replying} onCancel={() => setReplying(null)} />}
          <Composer
            variant={bot ? 'bot' : 'compact'}
            {...controls}
            autoFocus={focusOnOpen}
            managedOffer={offer ?? controls.managedOffer}
            onChangeAccount={offer ? () => setSwitching(offer.selectionId) : undefined}
            onSend={send}
            onStop={noStop}
            readOnly={detail?.readOnly === true}
            pendingSeed={restore ?? seed}
            onSeedConsumed={seed ? consumeBotPrompt : () => setRestore(null)}
            recoverDraft={
              eligible && !botPrompt
                ? {
                    key: newChatDraftKey(teamId, draftSurfaceId),
                    label: t('Open saved draft with {name}', { name: title }),
                  }
                : undefined
            }
            draftKey={composerDraftKey(teamId, channelId)}
            dropRegisterRef={dropRef}
            mentionScope={{
              teamId,
              sessionId: channelId,
              only: { agentIds: agents.map((agent) => agent.sessionId), selfId: user.id },
            }}
            placeholder={t('Message {name}', { name: title })}
            setupAction={bot && botOwned ? <BotToolsButton /> : undefined}
          />
        </>
      )}
    </div>
  )
}
