import { Check, Download } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'

import { api, parseAtlasError } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { canEditSkills } from '../skills/skillsShared'

import { skillMarkdown } from './catalogContent'
import { SkillIcon } from './CatalogPicker'
import { DetailSection, ExampleRequest, MarketplaceDetail } from './MarketplaceDetail'
import { ScopePicker } from './ScopePicker'

import type { CatalogSkill } from './catalogContent'
import type { TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'
import type { SkillScope } from '../../api'

const SkillFiles = lazy(() => import('./SkillFiles'))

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
      await reload()
    } catch (cause) {
      setFailure(parseAtlasError(cause).message)
    } finally {
      setBusy(false)
    }
  }

  const markdown = skillMarkdown(skill)
  const actions = (
    <>
      <ScopePicker
        disabled={busy}
        label={t('Install for')}
        value={scope}
        allowTeam={canEditSkills(team.role) || installed.team?.has(skill.slug) === true}
        onChange={(next) => {
          setScope(next)
          setFailure('')
        }}
      />
      {present ? (
        <Button
          size="sm"
          className="[&[data-slot]]:rounded-full"
          onClick={() => navigate({ section: 'installed', scope, item: skill.slug })}
        >
          <Check size={15} />
          {t('Manage skill')}
        </Button>
      ) : (
        <Button
          size="sm"
          className="[&[data-slot]]:rounded-full"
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
    </>
  )

  return (
    <MarketplaceDetail
      kind={`${t('Skill')} · Ngertiin · v1.0.0`}
      title={skill.name}
      summary={skill.summary}
      artwork={<SkillIcon />}
      actions={actions}
    >
      <div className="space-y-2 text-[13px] text-secondary">
        <p>
          {scope === 'personal'
            ? t('Available to your Bots only.')
            : t('Shared with everyone in this workspace.')}
        </p>
        {scope === 'personal' && installed.team?.has(skill.slug) && (
          <p className="text-status-warning">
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
                void reload()
              }}
            >
              {t('Refresh')}
            </Button>
          </div>
        )}
      </div>
      <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
        <SkillFiles
          prefix=""
          files={[
            { key: 'SKILL.md', size: new TextEncoder().encode(markdown).length, etag: skill.slug },
          ]}
          main={{ text: markdown, textTruncated: false }}
        />
      </Suspense>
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
    </MarketplaceDetail>
  )
}
