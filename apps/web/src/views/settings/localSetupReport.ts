import { t } from '../../i18n'
import { shortPath } from './localSetupPaths'
import type { LocalSetupResult } from '../../api'

type Skipped = LocalSetupResult['skipped'][number]

const SKIP_REASON: Record<Exclude<Skipped['reason'], 'name_clash'>, string> = {
  too_large: t('larger than 4 MB'),
  too_many_files: t('too many files or links to read in full'),
  name_taken: t('a personal skill with this name already exists'),
  over_budget: t('over the runtime’s skill budget'),
  unreadable: t('some of its files could not be read'),
  needs_review: t('it links outside its folder and waits for your review'),
}

/** Why a skill stayed here; a name in two folders says which copy is in Ngertiin. */
export function skipReason(skill: Skipped, home: string): string {
  if (skill.reason !== 'name_clash') return SKIP_REASON[skill.reason]

  return t('the copy in {folder} is not synced: {first} comes first and has one too', {
    folder: shortPath(skill.folder ?? '', home),
    first: shortPath(skill.syncedFrom ?? '', home),
  })
}

export function skillCount(count: number): string {
  return count === 1 ? t('1 skill') : t('{n} skills', { n: count.toLocaleString() })
}

export function fileCount(count: number): string {
  return count === 1 ? t('1 file') : t('{n} files', { n: count.toLocaleString() })
}

function instructionCount(count: number): string {
  return count === 1
    ? t('1 personal instruction')
    : t('{n} personal instructions', { n: count.toLocaleString() })
}

export function instructionLine(last: LocalSetupResult, chars: number | null): string {
  switch (last.instruction) {
    case 'synced':
      return t('CLAUDE.md synced as {count}.', { count: instructionCount(last.instructionParts) })
    case 'too_long':
      return t(
        'CLAUDE.md ({n} characters) does not fit in your personal instructions’ limit, so it was not synced.',
        { n: (chars ?? 0).toLocaleString() },
      )
    case 'removed':
      return t('CLAUDE.md is gone from this computer, so its personal instructions were removed.')
    case 'none':
      return t('No CLAUDE.md on this computer.')
  }
}
