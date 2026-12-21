import clsx from 'clsx'
import { ChevronRight, Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import { t } from '../../../i18n'
import { Kbd } from '../../ui/kbd'
import { Menu, MenuItem, MenuContent, MenuTrigger } from '../../ui/menu'

import { ComposerMenuIcon } from './ComposerMenuIcon'

import type { ComposerTrigger } from './composerSelection'
import type { RefObject } from 'react'

export { BypassControlMenu } from './BypassControlMenu'

function MenuLabel({ label, detail }: { label: string; detail: string }) {
  return (
    <span className="flex flex-col leading-5 @[400px]:flex-row @[400px]:flex-wrap @[400px]:gap-x-2.5">
      <span>{label}</span>
      <span className="text-xs leading-4 text-secondary @[400px]:text-[13px] @[400px]:leading-5">
        {detail}
      </span>
    </span>
  )
}

export function ComposerAttachmentMenu({
  anchor,
  stash,
  open,
  onOpenChange,
  hero,
  commands,
  mentions,
  skills,
  onTrigger,
  onSelectAttachment,
  onSelectFolderAttachment,
}: {
  anchor: RefObject<HTMLDivElement | null>
  stash?: { label: string; run: () => void }
  open: boolean
  onOpenChange: (open: boolean) => void
  hero: boolean
  commands: boolean
  mentions: boolean
  skills: boolean
  onTrigger: (trigger: ComposerTrigger) => void
  onSelectAttachment: () => void
  onSelectFolderAttachment: () => void
}) {
  const [attachments, setAttachments] = useState(false)
  // The editor must own focus before its picker can read the caret.
  const pending = useRef<ComposerTrigger | null>(null)

  function queuePicker(trigger: ComposerTrigger) {
    pending.current = trigger
  }

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        if (next) setAttachments(false)
        onOpenChange(next)
      }}
      onOpenChangeComplete={(shown) => {
        if (shown || !pending.current) return
        const trigger = pending.current

        pending.current = null
        onTrigger(trigger)
      }}
    >
      <MenuTrigger
        className={clsx(
          hero ? 'size-8 rounded-full' : 'size-7 rounded-md',
          'flex shrink-0 items-center justify-center text-secondary transition-colors hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main',
        )}
        title={t('Add to message')}
        aria-label={t('Add to message')}
      >
        <Plus className="size-4" strokeWidth={2.2} />
      </MenuTrigger>
      <MenuContent
        anchor={anchor}
        side="top"
        sideOffset={6}
        finalFocus={() => !pending.current}
        onKeyDownCapture={(event) => {
          if (attachments && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
            event.preventDefault()
            event.stopPropagation()
            setAttachments(false)
          }
        }}
        className="@container w-[var(--anchor-width)] [&[role=menu]]:rounded-[18px] bg-surface-raised p-1.5 [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:rounded-xl"
      >
        <MenuItem
          icon={<ComposerMenuIcon name={attachments ? 'back' : 'attach'} />}
          hint={!attachments && <ChevronRight className="size-4" />}
          closeOnClick={false}
          onClick={() => setAttachments(!attachments)}
        >
          {attachments ? (
            t('Back')
          ) : (
            <MenuLabel label={t('Attach files or a folder')} detail={t('From this device')} />
          )}
        </MenuItem>
        {attachments ? (
          <>
            <MenuItem icon={<ComposerMenuIcon name="files" />} onClick={onSelectAttachment}>
              {t('Choose files')}
            </MenuItem>
            <MenuItem icon={<ComposerMenuIcon name="folder" />} onClick={onSelectFolderAttachment}>
              {t('Choose a folder')}
            </MenuItem>
          </>
        ) : (
          <>
            {commands && (
              <MenuItem
                icon={<ComposerMenuIcon name="command" />}
                hint={<Kbd combo="/" className="min-w-5 justify-center text-[12px]" />}
                onClick={() => queuePicker('/')}
              >
                <MenuLabel label={t('Use a command')} detail={t('Browse quick actions')} />
              </MenuItem>
            )}
            {mentions && (
              <MenuItem
                icon={<ComposerMenuIcon name="mention" />}
                hint={<Kbd combo="@" className="min-w-5 justify-center text-[12px]" />}
                onClick={() => queuePicker('@')}
              >
                <MenuLabel
                  label={t('Mention')}
                  detail={skills ? t('Files, apps, or tasks') : t('People, Bots, or tasks')}
                />
              </MenuItem>
            )}
            {skills && (
              <MenuItem
                icon={<ComposerMenuIcon name="skill" />}
                hint={<Kbd combo="$" className="min-w-5 justify-center text-[12px]" />}
                onClick={() => queuePicker('$')}
              >
                <MenuLabel label={t('Use a skill')} detail={t('Apply saved instructions')} />
              </MenuItem>
            )}
            {stash && (
              <MenuItem icon={<ComposerMenuIcon name="draft" />} onClick={stash.run}>
                {stash.label}
              </MenuItem>
            )}
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
