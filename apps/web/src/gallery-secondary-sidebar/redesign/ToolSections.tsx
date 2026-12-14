import { GitBranch, Laptop, Plug, ShieldCheck, Zap } from 'lucide-react'
import { Switch } from '../../components/ui/Switch'
import type { CredentialSelectorControl } from '../../components/agent/panel/credentialSections'
import type { ReactNode } from 'react'
import { Row, Section, LiveDot } from '../../components/secondary-sidebar/rows'

/* ---------- Tools ---------- */

type Grant = {
  key: string
  icon: ReactNode
  label: string
  detail: string
  on: boolean
  toggle: (on: boolean) => void
  live?: boolean
}

function toggleId(list: string[] = [], id: string, on: boolean) {
  const ids = new Set(list)

  if (on) ids.add(id)
  else ids.delete(id)

  return Array.from(ids)
}

function grantsOf({ options, value, onChange }: CredentialSelectorControl): Grant[] {
  // shortcut: lists the providers the gallery's sample team has; the rest stay in the production menu.
  return [
    ...(options.githubInstallations ?? []).map((each) => ({
      key: each.installationId,
      icon: <GitBranch />,
      label: 'GitHub',
      detail: each.accountLogin,
      on: value.githubInstallationIds.includes(each.installationId),
      toggle: (on: boolean) =>
        onChange({
          ...value,
          githubInstallationIds: toggleId(value.githubInstallationIds, each.installationId, on),
        }),
    })),
    ...(options.composioConnections ?? []).map((each) => ({
      key: each.id,
      icon: <Plug />,
      label: each.label,
      detail: each.scope === 'team' ? 'Team' : 'Personal',
      on: value.composioConnectionIds?.includes(each.id) ?? false,
      toggle: (on: boolean) =>
        onChange({
          ...value,
          composioConnectionIds: toggleId(value.composioConnectionIds, each.id, on),
        }),
    })),
    ...(options.devices ?? []).map((each) => ({
      key: each.deviceId,
      icon: <Laptop />,
      label: each.label,
      detail: each.available ? 'Online' : 'Offline',
      live: each.available,
      on: value.deviceIds.includes(each.deviceId),
      toggle: (on: boolean) =>
        onChange({ ...value, deviceIds: toggleId(value.deviceIds, each.deviceId, on) }),
    })),
  ]
}

/** What the Bot may use, one switch each. */
export function ToolsSection({
  credentials,
}: {
  credentials: CredentialSelectorControl | undefined
}) {
  if (!credentials) return null
  const grants = grantsOf(credentials)

  return (
    <Section id="tools" title="Tools" count={grants.filter((grant) => grant.on).length}>
      <ul>
        {grants.map((grant) => (
          <Row
            key={grant.key}
            icon={
              <span className="relative [&>svg]:size-4">
                {grant.icon}
                {grant.live !== undefined && <LiveDot live={grant.live} />}
              </span>
            }
            title={grant.label}
            note={grant.detail}
            muted={!grant.on}
            end={
              <Switch
                checked={grant.on}
                onChange={grant.toggle}
                disabled={credentials.saving}
                label={`${grant.label} access`}
              />
            }
          />
        ))}
      </ul>
    </Section>
  )
}

/* ---------- Access ---------- */

/** Auto mode or Full access, as one switch: no block of its own. */
export function AccessToggle({
  bypass,
}: {
  /** Undefined until the Bot's mode loads. */
  bypass: { active: boolean | undefined; onSelect: (bypass: boolean) => void } | undefined
}) {
  if (bypass?.active === undefined) return null

  return (
    <section id="ssr-access" aria-label="Access" className="ssr-sec">
      <ul className="ssr-group">
        <Row
          icon={bypass.active ? <Zap /> : <ShieldCheck />}
          title="Full access"
          note={bypass.active ? 'Runs every step without asking' : 'Asks before risky steps'}
          end={<Switch checked={bypass.active} onChange={bypass.onSelect} label="Full access" />}
        />
      </ul>
    </section>
  )
}
