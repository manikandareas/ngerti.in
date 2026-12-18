import { Eye, Loader2, Mail, Pencil, Send, ShieldCheck, UserPlus } from 'lucide-react'
import { useId } from 'react'

import { Avatar } from '../../components/Avatar'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group'
import { t } from '../../i18n'

import { INVITE_ROLES, roleDetail, roleLabel } from './memberRows'

import type { AtlasTeam, TeamRole } from '../../types'
import type { FormEvent } from 'react'

const roleIcons = { EDITOR: Pencil, VIEWER: Eye, ADMINISTRATOR: ShieldCheck }

export function InviteMemberModal({
  team,
  open,
  submitting,
  email,
  onEmailChange,
  role,
  onRoleChange,
  onClose,
  onSubmit,
}: {
  team?: Pick<AtlasTeam, 'id' | 'name' | 'avatarUrl'>
  open: boolean
  submitting: boolean
  email: string
  onEmailChange: (value: string) => void
  role: TeamRole
  onRoleChange: (role: TeamRole) => void
  onClose: () => void
  onSubmit: (e: FormEvent) => void
}) {
  const detailId = useId()

  return (
    <Modal
      open={open}
      onClose={() => {
        // A dismissal mid-flight would let the pending completion close (and
        // clear) a modal the user has since reopened.
        if (!submitting) onClose()
      }}
      title={t('Invite member')}
      appearance="prompt"
      width={448}
      headerLeading={
        <span
          className="mr-1 mt-1 flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-sunken text-secondary"
          aria-hidden="true"
        >
          {team ? (
            <Avatar
              teamId={team.id}
              src={team.avatarUrl}
              name={team.name}
              size={44}
              className="rounded-xl"
            />
          ) : (
            <UserPlus size={21} />
          )}
        </span>
      }
      description={
        team ? (
          <span className="block truncate" title={team.name}>
            {team.name}
          </span>
        ) : (
          t('Send a workspace invitation by email.')
        )
      }
    >
      <form onSubmit={onSubmit} className="space-y-5 px-5 pb-5 pt-2">
        <label className="block">
          <span className="mb-2 block text-[13px] font-medium text-main">{t('Email')}</span>
          <InputGroup className="flex h-10 items-center gap-2.5 rounded-[10px] border border-line-control bg-surface px-3 transition-colors">
            <Mail className="size-4 shrink-0 text-tertiary" strokeWidth={1.8} />
            <InputGroupInput
              type="email"
              required
              autoFocus
              readOnly={submitting}
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              placeholder="teammate@example.com"
              className="text-[14px] text-main placeholder:text-tertiary"
            />
          </InputGroup>
        </label>
        <div>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="text-[13px] font-medium text-main">{t('Joins as')}</span>
            <span className="text-[12px] text-tertiary">
              {t('You can change it after they join.')}
            </span>
          </div>
          <RadioGroup
            name="invite-role"
            aria-label={t('Joins as')}
            aria-describedby={detailId}
            value={role}
            disabled={submitting}
            onValueChange={onRoleChange}
            className="grid grid-cols-3 gap-1 rounded-xl bg-surface-sunken p-1"
          >
            {INVITE_ROLES.map((option) => {
              const Icon = roleIcons[option]
              return (
                <RadioGroupItem key={option} value={option}>
                  <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>{roleLabel(option)}</span>
                </RadioGroupItem>
              )
            })}
          </RadioGroup>
          <p
            id={detailId}
            aria-live="polite"
            className="mt-2.5 min-h-10 text-[12.5px] leading-5 text-secondary"
          >
            {roleDetail(role)}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={!email.trim() || submitting}>
            {submitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            {submitting ? t('Inviting…') : t('Invite')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
