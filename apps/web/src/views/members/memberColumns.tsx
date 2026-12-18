import clsx from 'clsx'
import { Eye, Mail, Pencil, ShieldCheck } from 'lucide-react'

import { Avatar } from '../../components/Avatar'
import { t } from '../../i18n'

import { formatDate, roleClass, roleLabel, rowDate, rowEmail, rowName } from './memberRows'

import type { MemberRow } from './memberRows'
import type { Column } from '../../components/Table'

// The trailing "⋯" column is appended by `Table` itself whenever the view
// passes `onRowContextMenu` — which this one gates on `canManageMembers`.
export function buildMemberColumns(currentUserId?: string): Column<MemberRow>[] {
  return [
    {
      key: 'name',
      header: t('Member'),
      width: 238,
      sortAccessor: rowName,
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0 py-3">
          {row.kind === 'member' ? (
            <Avatar
              userId={row.member.id}
              src={row.member.avatarURL}
              name={row.member.name || row.member.email}
              size={36}
              className="rounded-full !shadow-none"
            />
          ) : (
            <div className="size-9 shrink-0 rounded-full border border-dashed border-line-control bg-surface-sunken flex items-center justify-center text-tertiary">
              <Mail className="w-3.5 h-3.5" strokeWidth={1.8} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-medium text-main">
                {row.kind === 'member' && rowName(row) === row.member.email && row.member.username
                  ? '@' + row.member.username
                  : rowName(row)}
              </span>
              {row.kind === 'member' && row.member.id === currentUserId && (
                <span className="text-[12px] text-tertiary">{t('You')}</span>
              )}
            </div>
            {row.kind === 'invitation' ? (
              <span className="text-[12px] text-warning">{t('Invited')}</span>
            ) : (
              row.member.username &&
              rowName(row) !== row.member.email && (
                <div className="truncate text-[12px] text-tertiary">@{row.member.username}</div>
              )
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'email',
      header: t('Email'),
      width: 214,
      sortAccessor: rowEmail,
      render: (row) => <span className="text-[13px] text-secondary">{rowEmail(row)}</span>,
    },
    {
      key: 'role',
      header: t('Role'),
      width: 124,
      sortAccessor: (row) => (row.kind === 'member' ? row.member.role : 'INVITED'),
      render: (row) =>
        row.kind === 'member' ? (
          <span
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] font-medium',
              roleClass(row.member.role),
            )}
          >
            {row.member.role === 'ADMINISTRATOR' ? (
              <ShieldCheck size={14} />
            ) : row.member.role === 'EDITOR' ? (
              <Pencil size={13} />
            ) : (
              <Eye size={14} />
            )}
            {roleLabel(row.member.role)}
          </span>
        ) : (
          // What they join as; the Member column already says "Invited", and the pending
          // tint and mail icon mark it. "Invited as …" would not fit this column.
          <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2 py-1 text-[12px] font-medium text-warning">
            <Mail className="w-3.5 h-3.5" strokeWidth={1.8} />
            {roleLabel(row.invitation.role ?? 'EDITOR')}
          </span>
        ),
    },
    {
      key: 'joinedAt',
      header: t('Joined|date'),
      width: 134,
      sortAccessor: rowDate,
      render: (row) => (
        <span className="tabular-nums text-tertiary">{formatDate(rowDate(row))}</span>
      ),
    },
  ]
}
