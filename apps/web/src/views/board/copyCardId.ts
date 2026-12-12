import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { copyLinkWithFeedback } from '../../lib/copyLink'

/** Copies a card's ID and says whether the browser accepted it. */
export function copyCardId(key: string) {
  return copyLinkWithFeedback(key, (text) => navigator.clipboard.writeText(text), {
    onSuccess: () => toast.success(t('Card ID copied'), undefined, { timeoutMs: 1200 }),
    onError: () => toast.error(t('Could not copy card ID'), t('Clipboard was blocked.')),
  })
}
