import { GitBranch, Laptop, Lock, Plug, Shield, Unlock } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'
import { takeBotAccessAsk, useBotAccessAsks } from '../../lib/botDetailsPanel'
import { BypassControlMenu } from '../agent/panel/composerMenus'
import { CredentialSelectorButton } from '../agent/panel/CredentialSelectorButton'
import { countSelectedCredentials } from '../agent/panel/credentialSelectorButtonCounts'
import { Row, LiveDot } from '../secondary-sidebar/rows'
import { Switch } from '../ui/Switch'
import { SummaryRow, SummarySection } from '../agent/summary/ChatSummaryRows'

import type { CredentialSelectorControl } from '../agent/panel/credentialSections'

/**
 * What a Bot may use, in its details: the same pickers and mode menu its chat's composer had,
 * each opening under its row. Only the owner changes them; anyone else reads them.
 */
export function BotAccessSection({
  credentials,
  bypassControl,
  owned,
}: {
  /** Undefined until the Bot's selection loads. */
  credentials: CredentialSelectorControl | undefined
  /** Undefined until the Bot's mode loads. */
  bypassControl?: { active: boolean | undefined; onSelect: (bypass: boolean) => void }
  owned: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  const asks = useBotAccessAsks()

  // The chat's choose-access banner asked for this section, before or after it was drawn.
  useEffect(() => {
    if (credentials && takeBotAccessAsk()) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [asks, credentials])

  if (!credentials) return null

  const { options, value, onChange, saving } = credentials
  const change = (
    key: 'githubInstallationIds' | 'composioConnectionIds' | 'deviceIds',
    id: string,
    enabled: boolean,
  ) => {
    const selected = value[key] ?? []

    onChange({
      ...value,
      [key]: enabled ? [...new Set([...selected, id])] : selected.filter((each) => each !== id),
    })
  }

  return (
    <SummarySection ref={ref} title={t('Tools')}>
      {owned ? (
        <>
          <ul>
            {options.githubInstallations.map((each) => (
              <Row
                key={each.installationId}
                icon={<GitBranch />}
                title="GitHub"
                note={each.accountLogin}
                end={
                  <Switch
                    checked={value.githubInstallationIds.includes(each.installationId)}
                    disabled={saving}
                    onChange={(enabled) =>
                      change('githubInstallationIds', each.installationId, enabled)
                    }
                    label={t('GitHub access')}
                  />
                }
              />
            ))}
            {options.composioConnections?.map((each) => (
              <Row
                key={each.id}
                icon={<Plug />}
                title={each.label}
                note={each.scope === 'team' ? t('Team') : t('Personal')}
                end={
                  <Switch
                    checked={value.composioConnectionIds?.includes(each.id) ?? false}
                    disabled={saving}
                    onChange={(enabled) => change('composioConnectionIds', each.id, enabled)}
                    label={t('{name} access', { name: each.label })}
                  />
                }
              />
            ))}
            {options.devices.map((each) => (
              <Row
                key={each.deviceId}
                icon={
                  <span className="relative">
                    <Laptop className="size-4" />
                    <LiveDot live={each.available === true} />
                  </span>
                }
                title={each.label}
                note={each.available ? t('Online') : t('Offline')}
                end={
                  <Switch
                    checked={value.deviceIds.includes(each.deviceId)}
                    disabled={
                      saving || (!each.available && !value.deviceIds.includes(each.deviceId))
                    }
                    onChange={(enabled) => change('deviceIds', each.deviceId, enabled)}
                    label={t('{name} access', { name: each.label })}
                  />
                }
              />
            ))}
          </ul>
          <CredentialSelectorButton {...credentials} hero={false} personalIdentity asRow />
          {bypassControl && <BypassControlMenu bypassControl={bypassControl} hero={false} asRow />}
        </>
      ) : (
        <>
          <SummaryRow
            icon={<Shield className="size-3.5" strokeWidth={1.8} />}
            label={t('Credentials')}
            note={countSelectedCredentials(credentials.value, credentials.options)}
          />
          <SummaryRow
            icon={<Laptop className="size-3.5" strokeWidth={1.8} />}
            label={t('Computers')}
            note={credentials.value.deviceIds.length}
          />
          {bypassControl?.active !== undefined && (
            <SummaryRow
              icon={
                bypassControl.active ? (
                  <Unlock className="size-3.5" strokeWidth={1.8} />
                ) : (
                  <Lock className="size-3.5" strokeWidth={1.8} />
                )
              }
              label={bypassControl.active ? t('Full Access') : t('Auto Mode')}
            />
          )}
        </>
      )}
    </SummarySection>
  )
}
