import clsx from 'clsx'
import { Eye as EyeIcon, Pencil as PencilIcon, Trash2 as Trash2Icon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'

import { SettingsRow } from './shared'

import type { Instruction } from '../../types/instructions'

/** One instruction as a settings row: its title and opening lines, open/delete, and its switch. */
export function InstructionCard({
  instruction,
  canEdit,
  busy,
  onToggle,
  onOpen,
  onDelete,
}: {
  instruction: Instruction
  canEdit: boolean
  busy: boolean
  onToggle: (enabled: boolean) => void
  onOpen: () => void
  onDelete: () => void
}) {
  return (
    <SettingsRow
      className={clsx('transition-opacity', !instruction.enabled && 'opacity-60')}
      label={
        <button type="button" onClick={onOpen} className="truncate text-left hover:underline">
          {instruction.title}
        </button>
      }
      description={
        <span className="line-clamp-2 whitespace-pre-wrap break-words">{instruction.content}</span>
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={canEdit ? t('Edit') : t('View')}
        onClick={onOpen}
      >
        <UiIcon size={14} icon={canEdit ? PencilIcon : EyeIcon} className="h-3.5 w-3.5" />
      </Button>
      {canEdit && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('Delete')}
          disabled={busy}
          onClick={onDelete}
        >
          <UiIcon size={14} icon={Trash2Icon} className="h-3.5 w-3.5" />
        </Button>
      )}
      <Switch
        checked={instruction.enabled}
        disabled={!canEdit || busy}
        onChange={onToggle}
        label={
          instruction.enabled
            ? t('Disable {title}', { title: instruction.title })
            : t('Enable {title}', { title: instruction.title })
        }
      />
    </SettingsRow>
  )
}
