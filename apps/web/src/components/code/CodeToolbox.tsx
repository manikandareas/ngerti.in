import { useState } from 'react'

import { t } from '../../i18n'
import { codeReferenceText } from '../agent/panel/codeReferences'
import { useCodeReferences, useWorkspaceTools } from '../agent/panel/useCodeReferences'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

import { ChevronRight, Wrench } from './icons'

import type { AgentConversation } from '../../api'
import type { CodeReference } from '../agent/panel/codeReferences'

type Props = { teamId: string; task: AgentConversation; attach: (text: string) => void }

export function CodeToolbox(props: Props) {
  const [open, setOpen] = useState(false)

  return (
    <div>
      <Button
        variant="plain"
        className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-state-hover"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Wrench className="size-3.5 text-tertiary" />
        <span className="mr-auto">{t('Skills and connections')}</span>
        <ChevronRight size={13} className={open ? 'rotate-90' : ''} />
      </Button>
      {open && <ToolList {...props} />}
    </div>
  )
}

function ToolList({ teamId, task, attach }: Props) {
  const [query, setQuery] = useState('')
  const listing = useWorkspaceTools(teamId, task, true)
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const skills = useCodeReferences(teamId, task, `$${query.trim()}`, {
    commands: task.runtimeState?.commands,
  })
  const tools: CodeReference[] = listing.isSuccess
    ? listing.data.tools
        .filter(matches)
        .map((name) => ({ kind: 'tool', value: name, label: name, detail: t('MCP tool') }))
    : []
  const apps: CodeReference[] = listing.isSuccess
    ? listing.data.connectors.filter(matches).map((name) => ({
        kind: 'connector',
        value: name,
        label: name,
        detail: t('Selected connection'),
      }))
    : []
  const references = [...apps, ...skills, ...tools]

  return (
    <div className="grid gap-2 py-1">
      <Input
        type="search"
        aria-label={t('Search skills and tools')}
        placeholder={t('Search skills and tools')}
        value={query}
        className="min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5"
        onChange={(e) => setQuery(e.target.value)}
      />
      <span className="text-tertiary">
        {t('Add a reference to your draft. Access is checked when the Task uses it.')}
      </span>
      {listing.isPending && <span role="status">{t('Checking tools…')}</span>}
      {listing.isError && (
        <Button
          variant="plain"
          type="button"
          className="text-left hover:underline"
          onClick={() => void listing.refetch()}
        >
          {t('Could not load tools. Retry')}
        </Button>
      )}
      {listing.isSuccess && !listing.data.connectors.length && !query && (
        <span className="text-tertiary">{t('No app connections selected')}</span>
      )}
      {listing.isSuccess && !references.length && <span role="status">{t('No matches')}</span>}
      <div className="grid max-h-56 overflow-y-auto scrollbar-thin">
        {references.map((row, index) => (
          <Button
            variant="plain"
            key={row.kind + row.value + String(index)}
            type="button"
            title={row.label}
            onClick={() => attach(codeReferenceText(row.kind, row.value))}
            className="grid min-w-0 gap-0.5 rounded-md px-1.5 py-1 text-left hover:bg-state-hover"
          >
            <span className="truncate text-main">{row.label}</span>
            <span className="truncate text-[11px] text-tertiary">{row.detail}</span>
          </Button>
        ))}
      </div>
    </div>
  )
}
