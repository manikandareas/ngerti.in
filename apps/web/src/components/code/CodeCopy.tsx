import { useEffect, useState } from 'react'

import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import { toast } from '../ui/toast'

import { Check, Copy } from './icons'

export function CodeCopy({
  value,
  label,
  small,
}: {
  value: string
  label: string
  small?: boolean
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)

    return () => window.clearTimeout(timer)
  }, [copied])

  return (
    <IconButton
      size={small ? 'sm' : 'md'}
      label={copied ? t('Copied') : label}
      icon={copied ? <Check /> : <Copy />}
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => toast.error(t('Could not copy to clipboard')),
        )
      }
    />
  )
}
