import { checkoutPath, validReference } from '../../../app/workspace/code/codeTabs'
import { t } from '../../../i18n'
import { svg } from '../../../lib/atlas-link-mention/icons'
import { fileTypeIconHtml } from '../../code/fileTypeIcons'

// Reference tokens are deliberately plain, readable prompt text. They carry
// no authority to read files, change a model, invoke tools or select a Project.
export type CodeReferenceKind = 'file' | 'model' | 'skill' | 'pull' | 'connector' | 'tool'
export type CodeReference = {
  kind: CodeReferenceKind
  value: string
  label: string
  detail?: string
  /** Matched characters in `label`, for highlighting. */
  positions?: number[]
}
const prefixes = {
  file: '@file',
  model: '@model',
  skill: '$skill',
  pull: '#pr',
  connector: '@app',
  tool: '@tool',
}

export const referencePattern =
  /((?:@file|@model|\$skill|#pr|@app|@tool)\("(?:[^"\\\r\n]|\\["\\])*"\))/g

export function codeReferenceText(kind: CodeReferenceKind, value: string) {
  return `${prefixes[kind]  }(${  JSON.stringify(value)  })`
}

export function codeReferenceChip(kind: CodeReferenceKind, value: string) {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  chip.className = 'atlas-mention'
  chip.dataset.codeReference = codeReferenceText(kind, value)
  chip.dataset.referenceKind = kind
  chip.title = kind === 'model' ? t('Reference only. The selected model stays the same.') : value
  chip.innerHTML =
    kind === 'file'
      ? fileTypeIconHtml(value)
      : svg(
          {
            model: 'layers',
            skill: 'bookOpen',
            pull: 'gitPullRequest',
            connector: 'plug',
            tool: 'wrench',
          }[kind],
        )
  const label = document.createElement('span')

  label.className = 'atlas-mention-label'
  // A file shows its name; the full path stays in the tooltip.
  label.textContent =
    kind === 'file'
      ? (value.split('/').at(-1) ?? value)
      : kind === 'pull'
        ? `#${  value.split('/').at(-1) ?? ''}`
        : kind === 'skill'
          ? `$${  value}`
          : kind === 'model'
            ? `${t('Model')  } · ${  value}`
            : kind === 'connector'
              ? `${t('App')  } · ${  value}`
              : kind === 'tool'
                ? `${t('Tool')  } · ${  value}`
                : value
  chip.appendChild(label)

  return chip
}

export function restoreCodeReference(text: string) {
  const kind = (Object.keys(prefixes) as CodeReferenceKind[]).find((name) =>
    text.startsWith(`${prefixes[name]  }(`),
  )

  if (!kind) return document.createTextNode(text)
  try {
    const value: unknown = JSON.parse(text.slice(prefixes[kind].length + 1, -1))

    if (
      validReference(value) &&
      (kind !== 'file' || checkoutPath(value)) &&
      (kind !== 'pull' || /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(value))
    )
      return codeReferenceChip(kind, value)
  } catch {
    /* Leave incomplete references as typed. */
  }

  return document.createTextNode(text)
}
