// Redesign: a skill's panel on the Skills page, from the props the page gives its own panel.
import { clsx } from 'clsx'
import {
  AlertTriangle,
  CircleCheck,
  CircleDashed,
  CircleX,
  FileText,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { VisibleErrorReporter } from '../../components/VisibleErrorReporter'
import { Age } from '../../components/Age'
import { Button } from '../../components/ui/button'
import { formatBytes } from '../../grafana/format'
import { SkillOriginRow, SkillSyncedFromRow } from '../../views/skills/SkillDetailSections'

import { DetailPanel, Fact, Facts, Notice, PanelAction, PanelHero, tag } from './DetailPanel'
import { Empty, Row, Section, iconButton } from './rows'
import { fromNow } from './rowLabels'

import type { TeamSkillHistory } from '../../api'
import type { SkillDetailPaneProps } from '../../views/skills/SkillDetailPane'

const plural = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? '' : 's'}`

function HistorySection({
  events,
  memberName,
}: {
  events: TeamSkillHistory['events']
  memberName: (userId: string | null | undefined) => string
}) {
  return (
    <Section id="history" title="History" count={events.length}>
      <ul>
        {events.slice(0, 20).map((event) => {
          const failed = event.status === 'failed' || event.status === 'partial'
          let icon = <CircleDashed />

          if (event.status === 'applied') icon = <CircleCheck className="text-status-success" />
          else if (failed) icon = <CircleX className="text-status-danger" />

          return (
            <Row
              key={event.id}
              icon={icon}
              title={event.action.replaceAll('_', ' ')}
              note={`${event.status} · ${memberName(event.actorUserId)} via ${event.source} · ${fromNow(event.createdAt)}`}
              end={
                <span className="shrink-0 font-mono text-[11px] text-tertiary">
                  {event.revision === null ? '—' : `r${String(event.revision)}`}
                </span>
              }
            >
              {event.error && (
                <p className="line-clamp-2 pr-3 pb-2.5 pl-[54px] text-[11.5px] text-status-danger">
                  <VisibleErrorReporter message={event.error} surface="skill_history_error" />
                  {event.error}
                </p>
              )}
            </Row>
          )
        })}
      </ul>
    </Section>
  )
}

function FilesSection({
  files,
  prefix,
  canDelete,
  onDeleteFile,
}: Pick<SkillDetailPaneProps, 'files' | 'canDelete' | 'onDeleteFile'> & { prefix: string }) {
  return (
    <Section id="files" title="Files" count={files.length}>
      {files.length === 0 ? (
        <Empty compact icon={<FileText />} title="No files yet" />
      ) : (
        <ul>
          {files.map((file) => {
            const name = file.key.slice(prefix.length) || file.key

            return (
              <Row
                key={file.key}
                icon={<FileText />}
                title={name}
                note={[formatBytes(file.size), fromNow(file.lastModified)]
                  .filter(Boolean)
                  .join(' · ')}
                end={
                  canDelete && (
                    <button
                      type="button"
                      aria-label={`Delete ${name}`}
                      onClick={() => onDeleteFile(file.key)}
                      className={clsx(iconButton, 'hover:text-status-danger')}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )
                }
              />
            )
          })}
        </ul>
      )}
    </Section>
  )
}

/** Puts a file under the skill: at the typed key, or in the typed folder when it ends in "/". */
function UploadSection({
  prefix,
  uploadKey,
  onUploadKeyChange,
  uploading,
  fileInputRef,
  onUploadFile,
}: Pick<
  SkillDetailPaneProps,
  'uploadKey' | 'onUploadKeyChange' | 'uploading' | 'fileInputRef' | 'onUploadFile'
> & { prefix: string }) {
  return (
    <Section id="upload" title="Upload a file">
      <div className="flex items-center gap-2 p-2">
        <input
          type="text"
          aria-label="File key"
          value={uploadKey}
          onChange={(event) => onUploadKeyChange(event.target.value)}
          spellCheck={false}
          placeholder={`${prefix}SKILL.md`}
          className="h-8 min-w-0 flex-1 rounded-xl bg-[rgb(var(--color-surface-sheet))] px-3 font-mono text-[12px] text-main shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))] outline-none focus:shadow-[inset_0_0_0_1px_rgb(var(--color-line-focus))]"
        />
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]

            if (!file) return
            let key = uploadKey.trim()

            if (key.endsWith('/')) {
              key = `${key}${file.name}`
              onUploadKeyChange(key)
            }
            onUploadFile(file, key)
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? 'Uploading…' : 'Choose file'}
        </Button>
      </div>
      <p className="px-3 pb-2.5 text-[11.5px] leading-relaxed text-tertiary">
        End the key with <span className="font-mono">/</span> to keep the file&apos;s own name.
      </p>
    </Section>
  )
}

export function SkillPanel(props: SkillDetailPaneProps) {
  const { teamId, skill, scope, files, history, members, skillMd, loading, canDelete } = props
  const prefix = `skills/${skill.name}/`
  const metadata = history?.metadata ?? skill.metadata
  const events = history?.events.filter((event) => event.phase === 'result') ?? []
  const memberName = (userId: string | null | undefined) => {
    if (!userId) return 'Unknown'
    const member = members.find((entry) => entry.id === userId)

    return member?.name || member?.username || userId.slice(0, 8)
  }

  return (
    <DetailPanel
      label={skill.displayName}
      kind={scope === 'personal' ? 'Personal skill' : 'Team skill'}
      onClose={props.onClose}
      actions={
        canDelete &&
        files.length > 0 && (
          <PanelAction
            label="Delete skill"
            icon={<Trash2 />}
            danger
            onClick={props.onDeleteSkill}
          />
        )
      }
    >
      <PanelHero
        icon={<Sparkles />}
        title={skill.displayName}
        note={<span className="font-mono">{skill.name}</span>}
      >
        <span className={tag}>{plural(skill.fileCount, 'file')}</span>
        <span className={tag}>{formatBytes(skill.totalBytes)}</span>
        {skill.lastModified && (
          <span className={tag}>
            Modified <Age value={skill.lastModified} />
          </span>
        )}
      </PanelHero>
      <div className="ssr-stack flex flex-col">
        {!skill.hasSkillMd && (
          <Notice icon={<AlertTriangle />}>
            No <code className="font-mono">SKILL.md</code>, so Ngertiin skips this skill.
          </Notice>
        )}
        {skill.description && (
          <Section id="about" title="About">
            <p className="px-3 py-2.5 text-[12.5px] leading-relaxed text-secondary">
              {skill.description}
            </p>
          </Section>
        )}
        {metadata && (
          <Section id="provenance" title="Provenance">
            <Facts>
              <Fact label="Created by">
                {metadata.legacy ? 'Unknown (legacy)' : memberName(metadata.createdByUserId)}
              </Fact>
              <Fact label="Source" mono>
                {metadata.createdSource}
              </Fact>
              {history?.origin && <SkillOriginRow origin={history.origin} />}
              <SkillSyncedFromRow teamId={teamId} scope={scope} name={skill.name} />
              <Fact label="Revision" mono>
                {metadata.revision}
              </Fact>
              <Fact label="Last changed">
                {memberName(metadata.updatedByUserId)}
                {metadata.updatedAt && ` · ${fromNow(metadata.updatedAt)}`}
              </Fact>
            </Facts>
            {metadata.legacy && (
              <p className="px-3 pb-2.5 text-[11.5px] leading-relaxed text-tertiary">
                This skill predates provenance tracking, so its creator is not known.
              </p>
            )}
          </Section>
        )}
        {loading ? (
          <p className="px-[10px] text-[12px] text-tertiary">Loading files…</p>
        ) : (
          <>
            {skillMd?.text && (
              <Section id="skill-md" title="SKILL.md">
                <pre className="max-h-[240px] overflow-auto px-3 py-2.5 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-secondary">
                  {skillMd.text}
                </pre>
                {skillMd.textTruncated && (
                  <p className="px-3 pb-2.5 text-[11.5px] text-tertiary">
                    Preview cut short: the file is too large to show whole.
                  </p>
                )}
              </Section>
            )}
            <FilesSection
              files={files}
              prefix={prefix}
              canDelete={canDelete}
              onDeleteFile={props.onDeleteFile}
            />
            {props.canEdit && <UploadSection {...props} prefix={prefix} />}
            {events.length > 0 && <HistorySection events={events} memberName={memberName} />}
          </>
        )}
      </div>
    </DetailPanel>
  )
}
