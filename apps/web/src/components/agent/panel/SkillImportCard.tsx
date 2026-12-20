import { useState } from 'react'

import { formatBytes } from '../../../grafana/format'
import { t } from '../../../i18n'
import { ScopePicker } from '../../../views/cloud/ScopePicker'
import { SkillIcon } from '../../SkillIcon'
import { Button } from '../../ui/button'

import type { SkillScope } from '../../../api'
import type { AgentInputRequest } from '../../../api/agent-input-request'
import type { ReactNode } from 'react'

type Props = {
  review: NonNullable<AgentInputRequest['skillImport']>
  source?: ReactNode
  disabled: boolean
  onAnswer: (scope: SkillScope | 'cancel') => Promise<boolean>
}

export function SkillImportCard({ review, source, disabled, onAnswer }: Props) {
  const [scope, setScope] = useState<SkillScope>(review.personalExists ? 'team' : 'personal')
  const [busy, setBusy] = useState<SkillScope | 'cancel' | null>(null)
  const [failed, setFailed] = useState(false)
  const submit = async (choice: SkillScope | 'cancel') => {
    if (busy || disabled) return
    setBusy(choice)
    setFailed(false)
    try {
      if (!(await onAnswer(choice))) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="chat-ask decision-folder flex min-w-0 flex-col gap-3 text-[13px] [overflow-wrap:anywhere]">
      {source}
      <div className="flex items-center gap-3">
        <SkillIcon />
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold">
            {t('Install {name}?', { name: review.name })}
          </h3>
          <p className="text-xs text-secondary">{review.source}</p>
        </div>
      </div>
      <p className="whitespace-pre-wrap leading-5 text-secondary">{review.description}</p>
      <details className="rounded-xl bg-surface-sunken px-3 py-2">
        <summary className="cursor-pointer text-[12px] font-medium">
          {review.fileCount === 1 ? t('1 file') : t('{count} files', { count: review.fileCount })}
          <span className="text-secondary"> · {formatBytes(review.totalBytes)}</span>
        </summary>
        <ul className="mt-2 max-h-44 overflow-y-auto font-mono text-[11.5px] leading-5 text-secondary">
          {review.files.map((path, index) => (
            <li key={index}>
              <bdi>{path}</bdi>
            </li>
          ))}
        </ul>
        {review.fileCount > review.files.length && (
          <p className="mt-1 text-xs text-secondary">
            {t('Showing the first {count} files.', { count: review.files.length })}
          </p>
        )}
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-secondary">{t('Install for')}</span>
        <ScopePicker
          label={t('Install for')}
          value={scope}
          onChange={setScope}
          disabled={disabled || Boolean(busy)}
          allowPersonal={!review.personalExists}
          allowTeam={review.allowTeam && !review.teamExists}
        />
      </div>
      {(review.personalExists || review.teamExists) && (
        <p className="text-xs text-status-warning">
          {review.teamExists
            ? t('The workspace skill with this name takes priority.')
            : t('A workspace skill with this name will take priority over your personal skill.')}
        </p>
      )}
      {scope === 'team' && (
        <p className="text-xs text-secondary">
          {t('Everyone in this workspace will be able to use this skill.')}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-xs text-error">
          {t('Could not complete the request. Review the package and try again.')}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || Boolean(busy)}
          onClick={() => void submit('cancel')}
        >
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={disabled || Boolean(busy)} onClick={() => void submit(scope)}>
          {busy === scope ? t('Installing…') : t('Install skill')}
        </Button>
      </div>
    </section>
  )
}
