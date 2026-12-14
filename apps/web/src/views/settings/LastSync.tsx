import { t } from '../../i18n'
import type { LocalSetupResult } from '../../api'

import { skillCount, fileCount, instructionLine, skipReason } from './localSetupReport.ts'

export function LastSync({
  last,
  claudeMdChars,
  home,
}: {
  last: LocalSetupResult
  claudeMdChars: number | null
  home: string
}) {
  return (
    <div className="space-y-2 text-[13px] text-secondary" role="status">
      <p>
        {last.removedSkills > 0
          ? t('Last synced {date}: {skills} in Ngertiin, {files} uploaded, {removed} removed.', {
              date: new Date(last.at).toLocaleString(),
              skills: skillCount(last.syncedSkills),
              files: fileCount(last.uploadedFiles),
              removed: skillCount(last.removedSkills),
            })
          : t('Last synced {date}: {skills} in Ngertiin, {files} uploaded.', {
              date: new Date(last.at).toLocaleString(),
              skills: skillCount(last.syncedSkills),
              files: fileCount(last.uploadedFiles),
            })}
      </p>
      <p>{instructionLine(last, claudeMdChars)}</p>
      {last.failed.length > 0 && (
        <p>
          {t('Ngertiin refused {skills}; they stay on this computer.', {
            skills: last.failed.join(', '),
          })}
        </p>
      )}
      {last.skipped.length > 0 && (
        <details>
          <summary className="cursor-pointer text-tertiary">
            {t('{skills} left on this computer', { skills: skillCount(last.skipped.length) })}
          </summary>
          <ul className="mt-2 max-h-60 space-y-0.5 overflow-auto text-[12px] text-tertiary">
            {last.skipped.map((skill) => (
              <li key={`${skill.name}\0${skill.folder ?? ''}`}>
                <span className="font-mono text-secondary">{skill.name}</span> —{' '}
                {skipReason(skill, home)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
