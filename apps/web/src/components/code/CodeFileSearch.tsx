import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'

import { X, ChevronUp, ChevronDown } from './icons'

export function CodeFileSearch({
  find,
  missing,
  match,
  onChange,
  onClose,
}: {
  find: string
  missing: boolean
  match: (reverse: boolean) => void
  onChange: (value: string) => void
  onClose: () => void
}) {
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        match(false)
      }}
    >
      <Input
        autoFocus
        className="flex-1"
        value={find}
        aria-label={t('Find in file')}
        placeholder={t('Find in file')}
        onChange={(e) => onChange(e.target.value)}
      />
      {missing && t('No matches')}
      <IconButton
        type="button"
        icon={<ChevronUp />}
        label={t('Previous match')}
        onClick={() => match(true)}
      />
      <IconButton type="submit" icon={<ChevronDown />} label={t('Next match')} />
      <IconButton type="button" icon={<X />} label={t('Close find')} onClick={onClose} />
    </form>
  )
}
