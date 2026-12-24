import { t } from '../../i18n'
import { Button } from '../ui/button'

export function CloudPrompts({ choose }: { choose: (text: string) => void }) {
  return (
    <div className="ml-9 flex flex-wrap gap-2 pb-3">
      {[
        [t('Summarize a file'), t('Help me turn a CSV into a short report with the key findings.')],
        [t('Plan my week'), t('Help me plan my week. Ask about my priorities first.')],
        [t('Draft an update'), t('Help me write a concise progress update for my team.')],
      ].map(([label, text]) => (
        <Button
          key={label}
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => choose(text)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}
