import { t } from '../../i18n'
import { Button } from '../ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../ui/menu'
import { toast } from '../ui/toast'

import {
  ArrowUpRight,
  CircleDot,
  Copy,
  GitPullRequest,
  Link,
  MoreHorizontal,
  Plus,
  View,
} from './icons'

import type { GithubLink, LinkList, WatchMode } from '../../lib/projectGithub'

export function LinkedGithubItem({
  item,
  data,
  busy,
  configure,
  open,
  external,
  start,
  unlink,
}: {
  item: GithubLink
  data: LinkList
  busy: boolean
  configure: (mode: WatchMode, relatedTo?: string | null) => void
  open: () => void
  external: () => void
  start: () => void
  unlink: () => void
}) {
  const parents = data.resources.filter(
    (other) =>
      other.id !== item.id &&
      other.provider === 'github' &&
      !other.kind &&
      other.repository === item.repository,
  )
  const unread = item.watch?.changedAt && item.watch.digest !== item.watch.lastSeen
  const Icon = item.kind === 'issue' ? CircleDot : GitPullRequest
  const relatedLabel = item.kind === 'issue' ? t('Related pull request') : t('Stacked on')
  const watch = { off: t('Off'), notify: t('Notify me'), wake: t('Wake task') }
  const detail = [
    item.repository,
    item.draft ? t('Draft') : item.state,
    item.headCommit?.slice(0, 8),
    item.health?.replaceAll('_', ' '),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="group flex items-center gap-1 rounded-md px-1 hover:bg-state-hover focus-within:bg-state-hover">
      <Button
        variant="plain"
        onClick={open}
        title={item.title}
        className="flex min-w-0 flex-1 items-start gap-2 rounded py-1.5 pl-1 text-left"
      >
        <Icon
          size={15}
          className={`mt-0.5 shrink-0 ${item.health ? 'text-status-warning' : item.state === 'open' ? 'text-status-success' : 'text-tertiary'}`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[13px] text-main">
            {unread && (
              <span
                aria-label={t('Unread')}
                className="size-1.5 shrink-0 rounded-full bg-accent-primary"
              />
            )}
            {item.number && (
              <span className="shrink-0 font-mono text-xs text-tertiary">#{item.number}</span>
            )}
            <span className="truncate font-medium">{item.title}</span>
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-tertiary" title={detail}>
            {detail}
          </span>
        </span>
      </Button>
      {item.watch && item.watch.mode !== 'off' && (
        <View size={13} className="text-tertiary" aria-label={watch[item.watch.mode]} />
      )}
      <Menu>
        <MenuTrigger
          className="code-menu-button"
          aria-label={t('Actions for {title}', { title: item.title })}
        >
          <MoreHorizontal />
        </MenuTrigger>
        <MenuContent align="end" className="w-52">
          <MenuItem
            icon={<Copy size={14} />}
            onClick={() =>
              void navigator.clipboard.writeText(item.url).then(
                () => toast.success(t('Copied')),
                () => toast.error(t('Could not copy to clipboard')),
              )
            }
          >
            {t('Copy link')}
          </MenuItem>
          <MenuItem icon={<ArrowUpRight size={14} />} onClick={external}>
            {t('Open externally')}
          </MenuItem>
          <MenuItem icon={<Plus size={14} />} onClick={start}>
            {t('New task')}
          </MenuItem>
          {item.provider === 'github' && item.state === 'open' && (
            <MenuSubmenu>
              <MenuSubmenuTrigger icon={<View size={14} />} disabled={busy}>
                {t('Watch')}
              </MenuSubmenuTrigger>
              <MenuContent side="left">
                {(['off', 'notify', 'wake'] as const).map((mode) => (
                  <MenuItem
                    key={mode}
                    selected={(item.watch?.mode ?? 'wake') === mode}
                    onClick={() => configure(mode)}
                  >
                    {watch[mode]}
                  </MenuItem>
                ))}
              </MenuContent>
            </MenuSubmenu>
          )}
          {item.provider === 'github' && parents.length > 0 && (
            <MenuSubmenu>
              <MenuSubmenuTrigger disabled={busy} icon={<Link size={14} />}>
                {relatedLabel}
              </MenuSubmenuTrigger>
              <MenuContent side="left" className="w-64">
                <MenuItem
                  selected={!item.relatedTo}
                  onClick={() => configure(item.watch?.mode ?? 'notify', null)}
                >
                  {t('None')}
                </MenuItem>
                {parents.map((parent) => (
                  <MenuItem
                    key={parent.id}
                    selected={item.relatedTo === parent.id}
                    onClick={() => configure(item.watch?.mode ?? 'notify', parent.id)}
                  >
                    <span className="block truncate">
                      #{parent.number} {parent.title}
                    </span>
                  </MenuItem>
                ))}
              </MenuContent>
            </MenuSubmenu>
          )}
          <MenuSeparator />
          <MenuItem destructive disabled={busy} onClick={unlink}>
            {t('Unlink')}
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  )
}
