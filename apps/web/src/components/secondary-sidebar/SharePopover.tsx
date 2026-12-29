// Redesign: the titlebar's Share card, drawn in the sidebar's blocks and rows. It runs on the
// production card's state (useSessionShare); only how it is shown is new.
import { Popover } from '@base-ui/react/popover'
import { clsx } from 'clsx'
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { ComputerUseConfirm } from '../../components/agent/ComputerUseConfirm'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import {
  AddedReceipt,
  ShareButtonFace,
  TitlebarDragSuspender,
} from '../../components/agent/ShareCard'
import { useSessionShare } from '../../components/agent/useSessionShare'
import { t } from '../../i18n'
import { takeGroupInvite } from '../channels/newGroup'

import { AddSection } from './AddSection'
import { Section, iconButton } from './rows'
import { LinkRow, AccessRow, PersonRow } from './ShareRows'

import type { ChannelAgent } from '../../api'

/** The titlebar's Share button and its card, in place of the production SessionParticipants. */
export function SharePopover({
  sessionId,
  teamId,
  title,
  currentUserId,
  canManage,
  compact,
  channel,
}: {
  sessionId: string
  teamId: string
  title: string
  currentUserId: string
  canManage: boolean
  compact?: boolean
  channel?: { agents: ChannelAgent[]; ownerId: string; onAgentsChange: () => void }
}) {
  const share = useSessionShare({ sessionId, teamId, currentUserId, canManage, channel })
  const chat = channel !== undefined
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (chat && canManage && trigger.current && takeGroupInvite(sessionId)) trigger.current.click()
  }, [chat, canManage, sessionId])

  return (
    <Popover.Root onOpenChange={share.onOpenChange}>
      <Popover.Trigger
        ref={trigger}
        title={t('Share with a teammate')}
        className="ssr-share titlebar-no-drag flex h-7 flex-shrink-0 items-center gap-2 rounded-md px-1.5 text-[12px] font-medium text-secondary transition-colors hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main"
      >
        <ShareButtonFace participants={share.everyone} compact={compact} />
      </Popover.Trigger>
      <Popover.Portal>
        <TitlebarDragSuspender />
        <Popover.Positioner align="end" sideOffset={6} collisionPadding={12} className="z-[1000]">
          <Popover.Popup
            className={(state) =>
              clsx(
                't-dropdown flex max-h-[min(640px,calc(100vh-80px))] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-[22px] bg-surface-sheet shadow-[0_16px_40px_-12px_rgba(0,0,0,0.45)] ring-1 ring-line-control/60 outline-none',
                state.open && 'is-open',
                state.transitionStatus === 'ending' && 'is-closing',
              )
            }
            style={{ transformOrigin: 'top right' }}
          >
            {share.added ? (
              <AddedReceipt
                added={share.added}
                detail={t('They can view and reply')}
                undoing={share.pending === 'undo'}
                onUndo={share.undo}
              />
            ) : (
              <div className="t-share-in flex min-h-0 flex-col">
                <header className="flex shrink-0 items-start gap-2 px-5 pt-4 pb-3">
                  <div className="min-w-0 flex-1">
                    <Popover.Title className="text-[15px] font-semibold text-main">
                      {t('Share')}
                    </Popover.Title>
                    <p className="truncate text-[12px] text-tertiary">{title}</p>
                  </div>
                  <Popover.Close aria-label={t('Close')} className={clsx('-mr-1.5', iconButton)}>
                    <X className="size-4" />
                  </Popover.Close>
                </header>
                <div className="ssr-stack flex min-h-0 flex-col overflow-y-auto pb-4">
                  {share.canPick ? (
                    <AddSection share={share} chat={chat} />
                  ) : (
                    <p className="px-2.5 text-[12px] text-tertiary">
                      {t('Only the owner can change who has access.')}
                    </p>
                  )}
                  <section aria-label={t('Link')} className="ssr-sec">
                    <ul className="ssr-group">
                      <LinkRow url={agentSessionUrl(teamId, sessionId)} />
                      <AccessRow
                        value={share.generalAccess}
                        editable={canManage && share.pending === null}
                        chat={chat}
                        onChange={share.changeGeneralAccess}
                      />
                    </ul>
                  </section>
                  <Section
                    id="share-people"
                    title={chat ? t('In this chat') : t('People')}
                    count={share.everyone.length}
                  >
                    <ul>
                      {share.everyone.map((person) => (
                        <PersonRow
                          key={person.id}
                          person={person}
                          share={share}
                          self={person.id === currentUserId}
                          canManage={canManage}
                        />
                      ))}
                    </ul>
                  </Section>
                </div>
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
      <ComputerUseConfirm request={share.computerUse} onClose={() => share.setComputerUse(null)} />
    </Popover.Root>
  )
}
