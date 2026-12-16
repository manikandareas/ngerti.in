import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { patchProject } from '../../lib/projectRegistry'
import { queryKeys } from '../../lib/query/keys'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { CodeSheet, SheetLed } from './CodeSheet'
import { ChevronDown, Play, Plus, Trash } from './icons'
import { PixelGlyph } from './PixelGlyph'

import type { Project } from '../../lib/projectRegistry'

type Script = NonNullable<Project['settings']['actions']>[number]

const blank = (): Script => ({ id: crypto.randomUUID(), name: '', command: '' })

/** One script: its name, the command in a prompt well, and when it runs on its own. */
function ScriptBlock({
  script,
  onChange,
  onRemove,
}: {
  script: Script
  onChange: (patch: Partial<Script>) => void
  onRemove: () => void
}) {
  const triggers = [
    ['runOnSetup', t('On new worktree')],
    ['runOnSettle', t('On settle')],
  ] as const

  return (
    <li className="code-script">
      <div className="flex items-center gap-2">
        <input
          value={script.name}
          maxLength={200}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder={t('Script name')}
          aria-label={t('Script name')}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-main outline-none placeholder:text-tertiary"
        />
        <Button
          variant="plain"
          className="code-detail-icon size-7"
          aria-label={t('Remove script')}
          onClick={onRemove}
        >
          <Trash size={15} />
        </Button>
      </div>
      <label className="code-script-command">
        <span aria-hidden className="select-none text-tertiary">
          $
        </span>
        <textarea
          rows={Math.min(6, Math.max(1, script.command.split('\n').length))}
          value={script.command}
          maxLength={8192}
          spellCheck={false}
          onChange={(event) => onChange({ command: event.target.value })}
          placeholder="bun install"
          aria-label={t('Command')}
        />
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-tertiary">{t('Also run')}</span>
        {triggers.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={Boolean(script[key])}
            className="code-script-chip"
            data-on={script[key] ? '' : undefined}
            onClick={() => onChange({ [key]: !script[key] })}
          >
            <SheetLed tone={script[key] ? 'on' : 'off'} />
            {label}
          </button>
        ))}
      </div>
    </li>
  )
}

function ScriptsDialog({
  teamId,
  project,
  onClose,
}: {
  teamId: string
  project: Project
  onClose: () => void
}) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [scripts, setScripts] = useState<Script[]>(
    project.settings.actions?.length ? project.settings.actions : [blank()],
  )
  const incomplete = scripts.some((row) => !row.name.trim() || !row.command.trim())
  const save = async () => {
    setBusy(true)
    try {
      await patchProject(teamId, project, { settings: { ...project.settings, actions: scripts } })
      await client.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      onClose()
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <CodeSheet
      glyph="script"
      title={t('Project scripts')}
      onClose={() => !busy && onClose()}
      context={
        <>
          <span className="text-main">{project.name}</span>
          <span aria-hidden>/</span>
          {t('Runs in the task checkout on the project computer')}
        </>
      }
      summary={
        <span className="code-sheet-note">
          <SheetLed tone="wait" />
          {t('Save only commands you trust.')}
        </span>
      }
      actions={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={busy || incomplete} onClick={() => void save()}>
            {t('Save scripts')}
          </Button>
        </>
      }
    >
      {scripts.length ? (
        <ul className="grid gap-2">
          {scripts.map((script, index) => (
            <ScriptBlock
              key={script.id}
              script={script}
              onChange={(patch) =>
                setScripts(scripts.map((row, i) => (i === index ? { ...row, ...patch } : row)))
              }
              onRemove={() => setScripts(scripts.filter((row) => row.id !== script.id))}
            />
          ))}
        </ul>
      ) : (
        <div className="grid justify-items-center gap-2 py-6 text-xs text-tertiary">
          <PixelGlyph name="script" />
          {t('No scripts. Saving removes them all from this project.')}
        </div>
      )}
      <Button
        variant="plain"
        className="code-sheet-add"
        disabled={scripts.length >= 32}
        onClick={() => setScripts([...scripts, blank()])}
      >
        <Plus size={15} />
        {t('Add script')}
      </Button>
    </CodeSheet>
  )
}

export function CodeProjectScripts({
  teamId,
  project,
  openActions,
}: {
  teamId: string
  project: Project
  openActions: () => void
}) {
  const [editing, setEditing] = useState(false)
  const hasScripts = Boolean(project.settings.actions?.length)

  return (
    <div className="flex items-center">
      {hasScripts && (
        <Button variant="plain" className="code-detail-row flex-1" onClick={openActions}>
          <Play />
          <span className="truncate">{t('Project scripts')}</span>
        </Button>
      )}
      <Button
        variant="plain"
        aria-label={hasScripts ? t('Edit project scripts') : t('Add project script')}
        className={hasScripts ? 'code-detail-icon' : 'code-detail-row w-full'}
        onClick={() => setEditing(true)}
      >
        {hasScripts ? (
          <ChevronDown />
        ) : (
          <>
            <Plus />
            {t('Add project script')}
          </>
        )}
      </Button>
      {editing && (
        <ScriptsDialog teamId={teamId} project={project} onClose={() => setEditing(false)} />
      )}
    </div>
  )
}
