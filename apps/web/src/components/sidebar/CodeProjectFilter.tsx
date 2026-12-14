import { newCodeDraft } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { Edit, Layers, Search, X } from '../code/icons'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { InputGroupInput } from '../ui/input-group'

import { CodeProjectMenu } from './CodeProjectMenu'
import { ProjectMark } from './ProjectMark'

import type { TaskGroups } from './useCodeTaskGroups'

export function CodeProjectFilter({ groups }: { groups: TaskGroups }) {
  const { teamId, paneId, search, create, select } = groups.input
  const { state, filter, setSelection, patch, projects, counts, query, setQuery, byKey } = groups
  const available = projects.filter((p) => !p.archivedAt && !p.unregisteredAt)
  const current = state.code
    ? byKey.get(`agent-session:${state.code}`)?.workspace?.projectId
    : state.drafts.find((d) => d.id === state.draftId)?.projectId
  const start = (id?: string) => {
    setQuery('')
    if (id) {
      newCodeDraft(teamId, paneId, id)
      select('team.agent')
    } else create()
  }
  const action =
    'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-primary data-[popup-open]:bg-state-selected'

  return (
    <div className="flex items-center gap-1 px-2 pb-2 pt-0.5">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-md pl-1 pr-0.5 text-tertiary hover:bg-state-hover focus-within:bg-state-hover focus-within:ring-1 focus-within:ring-inset focus-within:ring-line-active">
        <Button
          variant="plain"
          className={action}
          aria-label={t('Search everywhere')}
          title={t('Search everywhere')}
          onClick={search}
        >
          <Search />
        </Button>
        <InputGroupInput
          value={query}
          type="text"
          aria-label={t('Search tasks')}
          placeholder={t('Search')}
          className="h-full text-sm text-primary placeholder:text-tertiary"
          onChange={(e) => {
            setQuery(e.target.value)
            setSelection([])
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setQuery('')
              e.currentTarget.blur()
            }
            if (e.key === 'Enter' && groups.order[0]) {
              e.preventDefault()
              select(groups.order[0].key)
            }
          }}
        />
        {query && (
          <IconButton
            size="sm"
            icon={<X />}
            label={t('Clear search')}
            onClick={() => setQuery('')}
          />
        )}
      </div>
      <CodeProjectMenu
        teamId={teamId}
        projects={projects}
        counts={counts}
        selected={filter}
        align="end"
        label={t('Filter by project')}
        trigger={
          <Button variant="plain" className={action} title={filter?.name ?? t('Filter by project')}>
            {filter ? <ProjectMark project={filter} /> : <Layers />}
          </Button>
        }
        onChoose={(project) => {
          setSelection([])
          patch({ filter: project?.id })
        }}
        groupByProject={Boolean(state.grouped)}
        onGroup={() => patch({ grouped: !state.grouped })}
      />
      {available.length > 1 && !available.some((p) => p.id === filter?.id) ? (
        <CodeProjectMenu
          teamId={teamId}
          projects={available}
          align="end"
          label={t('New Task')}
          trigger={
            <Button
              variant="plain"
              title={t('New Task')}
              className={action}
              onClick={(e) => {
                if (e.shiftKey && current && available.some((p) => p.id === current)) {
                  e.preventDefault()
                  start(current)
                }
              }}
            >
              <Edit />
            </Button>
          }
          onChoose={(project) => start(project?.id)}
        />
      ) : (
        <IconButton
          label={t('New Task')}
          shortcut="mod+n"
          icon={<Edit />}
          onClick={() =>
            start(
              filter && !filter.archivedAt && !filter.unregisteredAt ? filter.id : available[0]?.id,
            )
          }
        />
      )}
    </div>
  )
}
