import { Check, Download, FileText } from 'lucide-react'
import { useState } from 'react'

import { api, parseAtlasError } from '../../api'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { canEditSkills } from '../skills/skillsShared'

import { skillMarkdown } from './catalogContent'
import { DetailSection, ExampleRequest, MarketplaceDetail } from './MarketplaceDetail'

import type { CatalogSkill } from './catalogContent'
import type { TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'
import type { SkillScope } from '../../api'

export function SkillPage({
  skill,
  team,
  navigate,
  inventory,
}: Pick<TeamHomeViewProps, 'team' | 'navigate'> & {
  skill: CatalogSkill
  inventory: ReturnType<typeof useInstalledSkills>
}) {
  const [chosenScope, setScope] = useState<SkillScope>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const { installed, errors, reload } = inventory
  const scope =
    chosenScope ??
    (installed.team?.has(skill.slug) && !installed.personal?.has(skill.slug) ? 'team' : 'personal')
  const present = installed[scope]?.has(skill.slug)
  const install = async () => {
    setBusy(true)
    setFailure('')
    try {
      const listing = await api.teamSkillsListObjects(team.id, scope)
      const prefix = `skills/${skill.slug}/`

      if (listing.truncated || listing.objects.some((entry) => entry.key.startsWith(prefix))) {
        throw new Error(t('Could not confirm this name is free. Check installed skills first.'))
      }
      await api.teamSkillsPutObject(
        team.id,
        `${prefix}SKILL.md`,
        {
          bytes: new TextEncoder().encode(skillMarkdown(skill)),
          filename: 'SKILL.md',
          createOnly: true,
          contentType: 'text/markdown',
        },
        scope,
      )
      inventory.markInstalled(scope, skill.slug)
    } catch (cause) {
      setFailure(parseAtlasError(cause).message)
    } finally {
      setBusy(false)
    }
  }

  const setup = (
    <>
      <h2 className="flex flex-wrap items-center justify-between gap-2 text-[16px] font-semibold tracking-[-0.02em]">
        {t('Installation')}
        {present && (
          <Badge variant="success">
            <Check size={14} />
            {t('Installed')}
          </Badge>
        )}
      </h2>
      <div className="space-y-1.5">
        <label className="block font-medium" htmlFor="skill-scope">
          {t('Install for')}
        </label>
        <AppSelect
          id="skill-scope"
          className="w-full"
          disabled={busy}
          ariaLabel={t('Install for')}
          value={scope}
          onValueChange={(v) => {
            setScope(v === 'personal' ? 'personal' : 'team')
            setFailure('')
          }}
          options={[
            { value: 'personal', label: t('Personal') },
            {
              value: 'team',
              label: t('Workspace'),
              disabled: !canEditSkills(team.role) && !installed.team?.has(skill.slug),
            },
          ]}
        />
        <p className="text-secondary">
          {scope === 'personal'
            ? t('Available to your Bots only.')
            : t('Shared with everyone in this workspace.')}
        </p>
      </div>
      {present ? (
        <Button
          className="w-full"
          onClick={() => navigate({ section: 'installed', scope }, skill.slug)}
        >
          {t('Manage skill')}
        </Button>
      ) : (
        <Button
          className="w-full"
          disabled={
            busy ||
            !installed[scope] ||
            Boolean(errors[scope]) ||
            (scope === 'team' && !canEditSkills(team.role))
          }
          onClick={() => void install()}
        >
          <Download size={15} />
          {busy ? t('Installing…') : t('Install skill')}
        </Button>
      )}
      {scope === 'personal' && installed.team?.has(skill.slug) && (
        <p className="text-xs text-secondary">
          {t('The workspace skill with this name takes priority.')}
        </p>
      )}
      {(failure || errors[scope]) && (
        <div role="alert" className="text-status-danger">
          {failure || errors[scope]}{' '}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFailure('')
              reload()
            }}
          >
            {t('Refresh')}
          </Button>
        </div>
      )}
    </>
  )

  return (
    <MarketplaceDetail
      kind={`${t('Skill')} · Ngertiin · v1.0.0`}
      title={skill.name}
      summary={skill.summary}
      tint={skill.tint}
      artwork={
        <div className="relative flex size-16 items-center justify-center rounded-xl bg-white shadow-sm before:absolute before:inset-0 before:-z-10 before:rotate-12 before:rounded-[inherit] before:bg-white/60 @[480px]:size-[86px] @[480px]:rounded-[20px]">
          <skill.icon className="size-8 @[480px]:size-10" strokeWidth={1.5} />
        </div>
      }
      aside={setup}
    >
      <DetailSection title={t('What you get')}>
        <ul className="space-y-3">
          {skill.outcomes.map((outcome) => (
            <li key={outcome} className="flex items-start gap-3 leading-[22px]">
              <span className="mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full bg-status-success/10 text-status-success">
                <Check size={12} strokeWidth={2.5} />
              </span>
              {outcome}
            </li>
          ))}
        </ul>
      </DetailSection>
      <ExampleRequest>{skill.example}</ExampleRequest>
      <details className="rounded-xl border border-line-control/75">
        <summary className="cursor-pointer px-4 py-3 text-[13px] font-medium">
          <FileText className="mx-1 inline align-text-bottom text-secondary" size={16} />
          {t('View instructions')} <span className="ml-1 text-xs text-tertiary">SKILL.md</span>
        </summary>
        <pre className="overflow-auto whitespace-pre-wrap break-words px-4 pb-4 text-xs leading-5 text-secondary">
          {skillMarkdown(skill)}
        </pre>
      </details>
    </MarketplaceDetail>
  )
}
