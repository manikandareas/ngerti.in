import clsx from 'clsx'
import {
  FileText,
  Boxes,
  BookOpen,
  Wrench,
  GitPullRequest,
  Unplug,
  Folder,
  Laptop,
} from 'lucide-react'
import { useId } from 'react'

import { t } from '../../../i18n'
import { Avatar } from '../../Avatar'
import { FileTypeIcon } from '../../code/FileTypeIcon'
import { AgentAvatar } from '../AgentAvatar'

import { deviceDetail } from './composerMention'
import { optionKey } from './composerMentionChips'
import { ComposerPicker, ComposerPickerRow } from './composerPicker'

import type { MentionOption } from './composerMentionChips'
import type { Popover } from '@base-ui/react/popover'
import type { ReactNode } from 'react'

function Row({ icon, label, detail }: { icon: ReactNode; label: string; detail?: string }) {
  return (
    <>
      {icon}
      <span className="truncate text-main">{label}</span>
      {detail && <span className="ml-auto truncate text-[11.5px] text-tertiary">{detail}</span>}
    </>
  )
}

function Highlight({ text, from, marks }: { text: string; from: number; marks: Set<number> }) {
  // Positions are UTF-16 indexes, like the matcher's.
  return Array.from({ length: text.length }, (_, index) =>
    marks.has(from + index) ? (
      <mark key={index} className="bg-transparent font-semibold text-main">
        {text[index]}
      </mark>
    ) : (
      text[index]
    ),
  )
}

function FileRow({ path, positions = [] }: { path: string; positions?: number[] }) {
  const split = path.lastIndexOf('/') + 1
  const marks = new Set(positions)

  return (
    <>
      <FileTypeIcon path={path} />
      <span className="truncate text-main">
        <Highlight text={path.slice(split)} from={split} marks={marks} />
      </span>
      {split > 0 && (
        <span className="ml-auto min-w-0 truncate text-[11.5px] text-tertiary" dir="rtl">
          <bdi>
            <Highlight text={path.slice(0, split - 1)} from={0} marks={marks} />
          </bdi>
        </span>
      )}
    </>
  )
}

const SECTION_TITLES: Record<MentionOption['kind'], string> = {
  file: t('Files'),
  model: t('Model references'),
  pull: t('Linked pull requests'),
  skill: t('Skills'),
  connector: t('Connected apps'),
  tool: t('MCP tools'),
  member: t('People'),
  device: t('Computers'),
  bot: t('Bots'),
  project: t('Projects'),
  flow: t('Flow tasks'),
  code: t('Code tasks'),
}

function MentionOptionRow({
  option,
  devices,
}: {
  option: MentionOption
  devices: Extract<MentionOption, { kind: 'device' }>['device'][]
}) {
  switch (option.kind) {
    case 'file':
      return <FileRow path={option.value} positions={option.positions} />
    case 'model':
    case 'pull':
    case 'skill':
    case 'connector':
    case 'tool': {
      const Icon = {
        file: FileText,
        model: Boxes,
        pull: GitPullRequest,
        skill: BookOpen,
        connector: Unplug,
        tool: Wrench,
      }[option.kind]

      return (
        <Row
          icon={<Icon size={16} className="shrink-0 text-tertiary" />}
          label={option.label}
          detail={option.detail}
        />
      )
    }
    case 'member':
      return (
        <Row
          icon={
            <Avatar
              userId={option.member.id}
              src={option.member.avatarURL}
              name={option.member.name}
              size={18}
              className="rounded-full"
            />
          }
          label={option.member.name || option.member.email}
          detail={option.member.email}
        />
      )
    case 'device':
      return (
        <Row
          icon={<Laptop size={16} className="shrink-0 text-tertiary" />}
          label={option.device.label}
          detail={deviceDetail(option.device, devices)}
        />
      )
    case 'project':
      return (
        <Row
          icon={<Folder size={16} className="shrink-0 text-tertiary" />}
          label={option.project.name}
          detail={option.detail}
        />
      )
    case 'flow':
    case 'code':
    case 'bot':
      return (
        <Row
          icon={
            <AgentAvatar
              agentId={option.session.sessionId}
              avatar={option.session.avatar}
              provider={option.session.agentRuntime}
              size={18}
            />
          }
          detail={option.detail}
          label={option.session.title || option.session.firstMessage || t('Untitled task')}
        />
      )
  }
}

/** Uses the same Base UI anchor positioning as the composer's menus. */
export function MentionPicker({
  options,
  active,
  anchor,
  onSelect,
  onActive,
  onClose,
  allDevices,
  fromMenu,
}: {
  fromMenu?: boolean
  options: MentionOption[]
  /** Every device, not just the matches shown, so a repeated name is caught. */
  allDevices: Extract<MentionOption, { kind: 'device' }>['device'][]
  active: number
  anchor: Popover.Positioner.Props['anchor']
  onSelect: (option: MentionOption) => void
  onActive: (index: number) => void
  onClose: () => void
}) {
  const headingId = useId()
  // Each kind is contiguous; `index` stays the option's place in the whole list.
  const sections = [...new Set(options.map((option) => option.kind))]
    .map((kind) => ({
      kind,
      rows: options.flatMap((option, index) => (option.kind === kind ? [{ option, index }] : [])),
    }))
    .filter((section) => section.rows.length > 0)

  return (
    <ComposerPicker
      open={options.length > 0}
      anchor={anchor}
      className={fromMenu ? 'w-[var(--anchor-width)]' : 'w-[340px] max-w-[90vw]'}
      onClose={onClose}
    >
      {sections.map(({ kind, rows }, sectionIndex) => (
        <div key={kind} role="group" aria-labelledby={`${headingId}-${kind}`}>
          <div
            id={`${headingId}-${kind}`}
            className={clsx(
              'px-2 pb-1 text-[11px] font-medium text-tertiary',
              sectionIndex === 0 ? 'pt-1' : 'pt-2',
            )}
          >
            {SECTION_TITLES[kind]}
          </div>
          {rows.map(({ option, index }) => (
            <ComposerPickerRow
              key={optionKey(option)}
              selected={index === active}
              onSelect={() => onSelect(option)}
              onActive={() => onActive(index)}
            >
              <MentionOptionRow option={option} devices={allDevices} />
            </ComposerPickerRow>
          ))}
        </div>
      ))}
    </ComposerPicker>
  )
}
