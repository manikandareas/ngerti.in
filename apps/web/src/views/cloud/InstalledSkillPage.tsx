import { lazy, Suspense, useState } from 'react'

import { Age } from '../../components/Age'
import { CloudUpload, MessageSquare, MoreHorizontal } from '../../components/code/icons'
import { ContextMenu } from '../../components/ContextMenu'
import { Button } from '../../components/ui/button'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { GithubSkillUpdatesDialog } from '../skills/GithubSkillUpdatesDialog'
import {
  SkillHistorySection,
  SkillOriginRow,
  SkillSyncedFromRow,
  SkillUploadSection,
} from '../skills/SkillDetailSections'
import { useSkillActions } from '../skills/useSkillActions'
import { useSkillMenu } from '../skills/useSkillMenu'
import { useSkillEditor } from '../skills/useTeamSkills'

import { SkillIcon } from './CatalogPicker'
import { DetailSection, MarketplaceDetail } from './MarketplaceDetail'

import type { TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'
import type { SkillScope } from '../../api'
import type { LoadState } from '../skills/skillsShared'

const SkillFiles = lazy(() => import('./SkillFiles'))

export function InstalledSkillPage({
  teamId,
  scope,
  name,
  currentUserId,
  inventory,
  back,
  onChat,
}: Pick<TeamHomeViewProps, 'teamId' | 'currentUserId' | 'back' | 'onChat'> & {
  inventory: ReturnType<typeof useInstalledSkills>
  name: string
  scope: SkillScope
}) {
  const [upload, setUpload] = useState(false)
  const manifest = inventory.manifests[scope]
  const failure = inventory.errors[scope]
  let state: LoadState = { kind: 'loading' }

  if (manifest) state = { kind: 'ready', manifest }
  else if (failure) state = { kind: 'error', message: failure }
  const list = useSkillEditor({ teamId, currentUserId, scope, state })
  const { selectedSkill, skillHistory, menu, canDelete, canPromote, setMenu } = list
  const removed = () => {
    void inventory.reload()
    back()
  }
  const actions = useSkillActions({
    ...list,
    teamId,
    scope,
    filter: name,
    reloadWithSkeleton: () => inventory.reloadScope(scope),
    onDeleted: removed,
  })
  const menuItems = useSkillMenu({
    teamId,
    scope,
    menu,
    canDelete,
    canPromote,
    deleteSkill: actions.deleteSkill,
    onPromoted: async () => {
      await inventory.reload()
      back()
    },
  })

  if (state.kind === 'error')
    return (
      <p role="alert" className="text-status-warning">
        {state.message}{' '}
        <Button size="sm" variant="ghost" onClick={() => void inventory.reload()}>
          {t('Retry')}
        </Button>
      </p>
    )
  if (state.kind === 'ready' && !state.manifest.skills.some((skill) => skill.name === name))
    return <p>{t('This item is unavailable.')}</p>
  if (!selectedSkill)
    return (
      <p role="status" className="text-secondary">
        {t('Loading…')}
      </p>
    )
  const skill = selectedSkill
  const prefix = `skills/${name}/`
  const events = skillHistory?.events.filter((event) => event.phase === 'result') ?? []
  const metadata = skillHistory?.metadata ?? skill.metadata
  const memberName = (id: string | null | undefined) => {
    const member = list.members.find((entry) => entry.id === id)

    return member?.name || member?.username || id?.slice(0, 8) || t('Unknown')
  }
  const canUpdate = list.canEdit && Boolean(skillHistory?.origin)
  const shadowed = scope === 'personal' && inventory.installed.team?.has(name)

  return (
    <MarketplaceDetail
      title={skill.displayName}
      kind={`${t('Skill')} · ${scope === 'personal' ? t('Personal') : t('Workspace')}`}
      summary={skill.description ?? ''}
      artwork={<SkillIcon />}
      actions={
        <>
          {(canDelete || canUpdate) && (
            <Button
              variant="ghost"
              size="sm"
              className="w-8 px-0"
              aria-label={t('Manage skill')}
              aria-haspopup="menu"
              onClick={(event) => {
                const { left, bottom } = event.currentTarget.getBoundingClientRect()

                setMenu({ skill, x: left, y: bottom })
              }}
            >
              <MoreHorizontal />
            </Button>
          )}
          {list.canEdit && (
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={upload}
              onClick={() => setUpload(!upload)}
            >
              <CloudUpload />
              {t('Upload file')}
            </Button>
          )}
          {skill.hasSkillMd && !shadowed && (
            <Button
              size="sm"
              className="[&[data-slot]]:rounded-full"
              onClick={() => onChat(t('Use the {name} skill to ', { name }), { send: false })}
            >
              <MessageSquare size={15} />
              {t('Try now')}
            </Button>
          )}
        </>
      }
    >
      <GithubSkillUpdatesDialog
        teamId={teamId}
        scope={scope}
        skill={name}
        disabled={!canUpdate}
        onUpdated={() =>
          void inventory
            .reloadScope(scope)
            .then((refreshed) => actions.reloadDetailForName(name, refreshed))
        }
        trigger={(start) =>
          menu && (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              items={
                canUpdate
                  ? [
                      { key: 'check-updates', label: t('Check for updates'), onSelect: start },
                      ...menuItems,
                    ]
                  : menuItems
              }
              onClose={() => setMenu(null)}
            />
          )
        }
      />
      {!skill.hasSkillMd && (
        <p className="text-[13px] text-status-warning">
          {t('No SKILL.md, so Ngertiin skips this skill.')}
        </p>
      )}
      {shadowed && (
        <p className="text-[13px] text-status-warning">
          {t('The workspace skill with this name takes priority.')}
        </p>
      )}
      {list.canEdit && upload && (
        <SkillUploadSection
          prefix={prefix}
          uploadKey={list.uploadKey}
          onUploadKeyChange={list.setUploadKey}
          uploading={list.uploading}
          fileInputRef={list.fileInputRef}
          onUploadFile={(file, key) => void actions.uploadFile(file, key)}
        />
      )}
      {state.kind === 'ready' && state.manifest.truncated && (
        <p className="text-xs text-status-warning">
          {t('Some files may be missing from this list.')}
        </p>
      )}
      {list.detailLoading ? (
        <p role="status">{t('Loading files…')}</p>
      ) : (
        <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <SkillFiles
            files={list.skillFiles}
            prefix={prefix}
            main={list.skillMd}
            store={{ teamId, scope }}
            onDelete={canDelete ? actions.deleteObject : undefined}
          />
        </Suspense>
      )}
      <DetailSection title={t('Information')}>
        <dl className="grid grid-cols-[minmax(0,30%)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13px] [overflow-wrap:anywhere] [&_dt]:text-secondary">
          <dt>{t('Size')}</dt>
          <dd>{formatBytes(skill.totalBytes)}</dd>
          {skill.lastModified && (
            <>
              <dt>{t('Last modified')}</dt>
              <dd>
                <Age value={skill.lastModified} />
              </dd>
            </>
          )}
          {metadata && (
            <>
              <dt>{t('Created by')}</dt>
              <dd>{metadata.legacy ? t('Unknown') : memberName(metadata.createdByUserId)}</dd>
              <dt>{t('Source')}</dt>
              <dd>{metadata.createdSource}</dd>
              <dt>{t('Revision')}</dt>
              <dd>{metadata.revision}</dd>
              <dt>{t('Last changed')}</dt>
              <dd>
                {memberName(metadata.updatedByUserId)}{' '}
                {metadata.updatedAt && <Age value={metadata.updatedAt} />}
              </dd>
            </>
          )}
          {skillHistory?.origin && <SkillOriginRow origin={skillHistory.origin} />}
          <SkillSyncedFromRow teamId={teamId} scope={scope} name={name} />
        </dl>
      </DetailSection>
      {events.length > 0 && <SkillHistorySection events={events} memberName={memberName} />}
    </MarketplaceDetail>
  )
}
