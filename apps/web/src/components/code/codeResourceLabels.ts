import {
  ChartNoAxesColumn,
  CalendarClock,
  Globe,
  Monitor,
  File,
  FileDiff,
  Files,
  GitBranch,
  GitPullRequest,
  History,
  Play,
  Search,
  Terminal,
  MessageSquare,
  ListTree,
  Link,
  Columns2,
} from './icons'
import { t } from '../../i18n'
import type { CodeResource, CodeTab } from '../../app/workspace/code/codeTabs'

export function resourceLabel(resource: CodeResource) {
  const labels = {
    usage: t('Usage and health'),
    jobs: t('Jobs'),
    browser: t('Browser'),
    device: t('Device'),
    files: t('Files'),
    search: t('Search'),
    diff: t('Diff'),
    git: t('Git'),
    pulls: t('Pull requests'),
    actions: t('Actions'),
    terminal: t('Terminal'),
    history: t('History'),
    links: t('Linked items'),
    attempts: t('Compare attempts'),
    subagents: t('Subagents'),
    chats: t('Side chats'),
    side: t('Side chat'),
  }

  if (resource.kind === 'file') return resource.path.split('/').at(-1) ?? resource.path
  if (resource.kind === 'pull')
    return (resource.issue ? t('Issue') + ' #' : 'PR #') + String(resource.number)
  if (resource.kind === 'diff') {
    if (resource.selection.commit) return resource.selection.commit.slice(0, 8)
    if (resource.selection.runId) return t('Turn diff')
  }

  return labels[resource.kind]
}
export function tabLabel({ resource, diff, runAt }: CodeTab) {
  if (resource.kind !== 'diff') return resourceLabel(resource)
  const selection = diff ?? resource.selection

  if (selection.runId && runAt) {
    const time = new Date(runAt)

    return t('Turn') + ' · ' + time.toLocaleTimeString()
  }

  return resourceLabel({ ...resource, selection })
}

export const resourceIcons = {
  usage: ChartNoAxesColumn,
  jobs: CalendarClock,
  browser: Globe,
  device: Monitor,
  files: Files,
  search: Search,
  file: File,
  diff: FileDiff,
  git: GitBranch,
  pulls: GitPullRequest,
  pull: GitPullRequest,
  actions: Play,
  terminal: Terminal,
  history: History,
  attempts: Columns2,
  chats: MessageSquare,
  side: MessageSquare,
  links: Link,
  subagents: ListTree,
}
