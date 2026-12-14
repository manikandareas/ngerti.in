import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { patchProject } from '../../lib/projectRegistry'
import { queryKeys } from '../../lib/query/keys'
import { ProjectActionsEditor } from '../sidebar/ProjectActionsEditor'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'
import { toast } from '../ui/toast'

import { ChevronDown, Play, Plus } from './icons'

import type { Project } from '../../lib/projectRegistry'

export function CodeProjectScripts({
  teamId,
  project,
  openActions,
}: {
  teamId: string
  project: Project
  openActions: () => void
}) {
  const [editing, setEditing] = useState<Project>()
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<NonNullable<Project['settings']['actions']>>([])
  const client = useQueryClient()
  const hasScripts = Boolean(project.settings.actions?.length)
  const save = async () => {
    if (!editing || busy) return
    setBusy(true)
    try {
      await patchProject(teamId, editing, { settings: { ...editing.settings, actions } })
      await client.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      setEditing(undefined)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center">
      {hasScripts && (
        <Button variant="plain" className="code-detail-row flex-1" onClick={openActions}>
          <Play />
          <span className="truncate">{t('Project scripts')}</span>
        </Button>
      )}
      <Popover
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (busy) return
          if (open)
            setActions(
              project.settings.actions?.length
                ? project.settings.actions
                : [{ id: crypto.randomUUID(), name: '', command: '' }],
            )
          setEditing(open ? project : undefined)
        }}
      >
        <PopoverTrigger
          aria-label={hasScripts ? t('Edit project scripts') : t('Add project script')}
          render={
            <Button
              variant="plain"
              className={hasScripts ? 'code-detail-icon' : 'code-detail-row w-full'}
            />
          }
        >
          {hasScripts ? (
            <ChevronDown />
          ) : (
            <>
              <Plus />
              {t('Add project script')}
            </>
          )}
        </PopoverTrigger>
        <PopoverContent className="w-[22rem]" align="end">
          <PopoverTitle className="px-3 pt-2 font-semibold">{t('Project scripts')}</PopoverTitle>
          <div className="min-h-0 overflow-y-auto px-3 pb-3">
            <ProjectActionsEditor inline actions={actions} onChange={setActions} />
          </div>
          <div className="flex justify-end gap-2 border-t border-line-control p-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(undefined)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={busy || actions.some((a) => !a.name.trim() || !a.command.trim())}
              onClick={() => void save()}
            >
              {t('Save')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
