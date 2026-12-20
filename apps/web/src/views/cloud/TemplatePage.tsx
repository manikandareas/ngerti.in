import clsx from 'clsx'
import { ArrowRight, CheckCircle2, Clock3, LockKeyhole } from 'lucide-react'
import { useState } from 'react'

import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { CredentialSelectorButton } from '../../components/agent/panel/CredentialSelectorButton'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { AppSelect } from '../../components/ui/select'
import { Textarea } from '../../components/ui/textarea'
import { t } from '../../i18n'

import { templates } from './catalogContent'
import { AppLogo, SkillIcon } from './CatalogPicker'
import { featuredApps } from './marketplace'
import { DetailBack, DetailSection, ExampleRequest, MarketplaceDetail } from './MarketplaceDetail'
import { useTemplateSetup } from './useTemplateSetup'

import type { BotTemplate } from './catalogContent'
import type { AppEntry } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'
import type { ReactNode } from 'react'

export function TemplatePage({
  bot,
  onSkillsChanged,
  teamId,
  active,
  back,
  renderConnector,
  onOpenBot,
}: Pick<TeamHomeViewProps, 'teamId' | 'onOpenBot' | 'back'> & {
  bot: BotTemplate
  onSkillsChanged: () => void
  active: Set<string>
  renderConnector: (app: AppEntry) => ReactNode
}) {
  const [connecting, setConnecting] = useState<AppEntry>()
  const {
    skill,
    name,
    setName,
    instructions,
    setInstructions,
    avatar,
    setAvatar,
    editing,
    setEditing,
    setRuntimeId,
    pending,
    result,
    busy,
    error,
    runtimeInstancesLoading,
    available,
    selected,
    item,
    access,
    create,
  } = useTemplateSetup(teamId, bot, onSkillsChanged)

  if (connecting)
    return (
      <>
        <DetailBack onClick={() => setConnecting(undefined)} label={bot.name} />
        {renderConnector(connecting)}
      </>
    )

  const choice = templates.find((entry) => entry.avatar === avatar) ?? bot
  const setup = item ? (
    <>
      <Badge variant="success">
        <CheckCircle2 size={16} />
        {t('Bot ready')}
      </Badge>
      {item.warnings.map((warning) => (
        <p key={warning} className="text-status-warning">
          {warning}
        </p>
      ))}
      <p>{t('Choose which accounts and devices this Bot can use.')}</p>
      {access && <CredentialSelectorButton {...access} hero={false} asRow />}
      <Button
        className="w-full"
        disabled={access?.saving}
        onClick={() => onOpenBot(item.privateChatId ?? item.sessionId)}
      >
        {t('Open chat')} <ArrowRight size={15} />
      </Button>
    </>
  ) : (
    <>
      <h2 className="text-[16px] font-semibold tracking-[-0.02em]">{t('Set up your Bot')}</h2>
      {editing && !pending ? (
        <>
          <fieldset className="min-w-0">
            <legend className="mb-2 font-medium">{t('Avatar')}</legend>
            <div className="grid max-w-80 grid-cols-6 gap-2">
              {templates.map((option) => (
                <Button
                  key={option.avatar}
                  variant="plain"
                  aria-label={option.name}
                  aria-pressed={avatar === option.avatar}
                  onClick={() => setAvatar(option.avatar)}
                  className={clsx(
                    'aspect-square min-w-0 rounded-lg',
                    option.tint,
                    avatar === option.avatar &&
                      'ring-2 ring-line-focus ring-offset-2 ring-offset-surface-sheet',
                  )}
                >
                  <BotAvatarImage file={option.avatar} className="pointer-events-none size-full" />
                </Button>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1.5">
            <span className="font-medium">{t('Bot name')}</span>
            <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="space-y-1.5">
            <label className="block font-medium" htmlFor="template-runtime">
              {t('Destination runtime')}
            </label>
            <AppSelect
              id="template-runtime"
              className="w-full"
              placeholder={runtimeInstancesLoading ? t('Loading…') : t('Choose a runtime')}
              value={selected?.id ?? ''}
              options={available.map((entry) => ({ value: entry.id, label: entry.label }))}
              onValueChange={setRuntimeId}
            />
          </div>
          {!runtimeInstancesLoading && !available.length && (
            <p className="text-status-warning">
              {t('An active runtime is required. Check Computers in Settings.')}
            </p>
          )}
          <p className="text-xs leading-[18px] text-secondary">
            {t(
              'The included skill will be added to your personal skills. Existing skills stay unchanged.',
            )}
          </p>
        </>
      ) : (
        !pending && (
          <p className="text-secondary">
            {t('Customize the name, avatar and instructions before creating your Bot.')}
          </p>
        )
      )}
      {error && (
        <p role="alert" className="text-status-danger">
          {error}
        </p>
      )}
      {result?.running && <p role="status">{t('Setup is still running.')}</p>}
      {editing ? (
        <Button
          className="w-full"
          disabled={busy || (!pending && (!selected || !name.trim() || !instructions.trim()))}
          onClick={() => void create()}
        >
          {busy
            ? t('Setting up…')
            : result?.running
              ? t('Check status')
              : pending
                ? t('Retry')
                : t('Create Bot')}
        </Button>
      ) : (
        <Button className="w-full" onClick={() => setEditing(true)}>
          {t('Use template')} <ArrowRight size={15} />
        </Button>
      )}
      <div className="flex gap-2 text-xs leading-[18px] text-secondary">
        <LockKeyhole size={14} className="mt-0.5 shrink-0" />
        {t('You choose which accounts to share after creation.')}
      </div>
    </>
  )

  return (
    <>
      <DetailBack onClick={back} current={bot.name} />
      <MarketplaceDetail
        title={item ? name.trim() : bot.name}
        summary={bot.summary}
        kind={t('Bot template')}
        artwork={
          <span className={clsx('grid place-items-center overflow-hidden', choice.tint)}>
            <BotAvatarImage file={avatar} idle className="size-14" />
          </span>
        }
        aside={setup}
      >
        {editing && !pending && (
          <DetailSection title={<label htmlFor="template-instructions">{t('Instructions')}</label>}>
            <Textarea
              id="template-instructions"
              rows={6}
              maxLength={8000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </DetailSection>
        )}
        <DetailSection title={t('Included in this template')}>
          <div className="flex items-center gap-3">
            <SkillIcon />
            <div>
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {skill.name}
                <Badge>{t('Skill')}</Badge>
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-secondary">{skill.summary}</p>
            </div>
          </div>
          {bot.routine && (
            <div className="mt-4 flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-avatar-sky text-onattention">
                <Clock3 size={18} />
              </span>
              <div>
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {t('Morning briefing')}
                  <Badge>{t('Off')}</Badge>
                </p>
                <p className="mt-0.5 text-[13px] text-secondary">{t('Weekdays at 8 AM')}</p>
              </div>
            </div>
          )}
        </DetailSection>
        {!item && (
          <DetailSection title={t('Optional connections')}>
            <div className="divide-y divide-line-control/60">
              {bot.providers.map((provider) => {
                const app = featuredApps.find((entry) => entry.provider === provider)!
                const connected = active.has(app.slug)

                return (
                  <div
                    key={provider}
                    className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <AppLogo app={app} />
                    <span className="flex-1 font-medium">{app.name}</span>
                    {connected && <Badge variant="success">{t('Connected')}</Badge>}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || Boolean(pending)}
                      onClick={() => setConnecting(app)}
                    >
                      {connected ? t('Manage') : t('Connect')}
                    </Button>
                  </div>
                )
              })}
            </div>
          </DetailSection>
        )}
        <ExampleRequest>{skill.example}</ExampleRequest>
      </MarketplaceDetail>
    </>
  )
}
