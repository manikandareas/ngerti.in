import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { request } from '../../workspace-request'
import { inputClasses } from '../settings/styles'

import { button, Logo } from './ConnectorLogo'

import type { Connection, Toolkit } from './marketplace'

export type CatalogActions = {
  path: string
  canManageTeam: boolean
  canConnect: boolean
  busy: boolean
  perform: (action: () => Promise<unknown>) => Promise<void>
}

function Scope({
  scope,
  setScope,
  team,
}: {
  scope: Connection['scope']
  setScope: (scope: Connection['scope']) => void
  team: boolean
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-secondary">
      {t('Connect as')}
      <select
        className={button}
        value={scope}
        onChange={(e) => setScope(e.target.value === 'team' ? 'team' : 'personal')}
      >
        <option value="personal">{t('Personal')}</option>
        <option value="team" disabled={!team}>
          {t('Workspace')}
        </option>
      </select>
    </label>
  )
}

export function Connections({ rows, actions }: { rows: Connection[]; actions: CatalogActions }) {
  const { busy, perform, path } = actions
  const [disconnect, setDisconnect] = useState<Connection | null>(null)

  return (
    <>
      {rows.map((row) => (
        <div
          key={row.id}
          className="flex flex-wrap items-center gap-2 border-b border-line-control/55 py-3"
        >
          <Logo src={row.logo} name={row.label} />
          <div className="min-w-0 flex-1 basis-44">
            <div className="truncate text-[13px] text-main">{row.label}</div>
            <div className="mt-1 text-xs text-secondary">
              {row.scope === 'personal' ? t('Personal') : t('Workspace')} ·{' '}
              {row.direct ? t('Custom MCP') : 'Composio'} ·{' '}
              {row.status === 'active' ? t('Connected') : t('Awaiting authorization')}
            </div>
          </div>
          {row.canManage !== false && (
            <>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void perform(() => request(`${path}/${row.id}/refresh`, 'POST'))}
              >
                {t('Check status')}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDisconnect(row)}>
                {t('Disconnect')}
              </Button>
            </>
          )}
        </div>
      ))}
      {disconnect && (
        <ConfirmDialog
          open
          destructive
          title={t('Disconnect {name}', { name: disconnect.label })}
          description={t('Bots using this connection will lose access.')}
          confirmLabel={t('Disconnect')}
          onClose={() => setDisconnect(null)}
          onConfirm={() => perform(() => request(`${path}/${disconnect.id}`, 'DELETE'))}
        />
      )}
    </>
  )
}

export function AddToolkit({ toolkit, actions }: { toolkit: Toolkit; actions: CatalogActions }) {
  const { path, busy, canConnect, canManageTeam, perform } = actions
  const [scope, setScope] = useState<Connection['scope']>('personal')

  if (!canConnect) return null

  return (
    <section className="space-y-3 py-5">
      <h3 className="text-[13px] font-medium text-main">{t('Connect through Composio')}</h3>
      <p className="text-xs text-secondary">
        {t('{n} tools', { n: toolkit.toolsCount })}
        {toolkit.authSchemes?.length ? ` · ${toolkit.authSchemes.join(', ')}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Scope scope={scope} setScope={setScope} team={canManageTeam} />
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void perform(async () => {
              const result = await request<{ authorizeUrl?: string }>(path, 'POST', {
                toolkit: toolkit.slug,
                scope,
              })

              if (result.authorizeUrl) await api.appOpenExternal(result.authorizeUrl)
            })
          }
        >
          {t('Add connection')}
        </Button>
      </div>
    </section>
  )
}

export function CustomMcp({ actions }: { actions: CatalogActions }) {
  const { path, canConnect, canManageTeam, busy, perform } = actions
  const [scope, setScope] = useState<Connection['scope']>('personal')
  const [auth, setAuth] = useState<'none' | 'api_key'>('none')

  if (!canConnect) return null

  return (
    <form
      className="max-w-lg space-y-4 pt-5 text-[13px] text-main"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const data = new FormData(form)

        void perform(async () => {
          await request(
            `${path}/custom`,
            'POST',
            {
              name: data.get('name'),
              url: data.get('url'),
              scope,
              auth,
              ...(auth === 'api_key' ? { apiKey: data.get('apiKey') } : {}),
            },
            90_000,
          )
          form.reset()
          setAuth('none')
          setScope('personal')
        })
      }}
    >
      <div>
        <h3 className="font-medium">{t('Add MCP server')}</h3>
        <p className="mt-1 text-xs text-secondary">
          {t('Connect directly to a remote HTTPS MCP server.')}
        </p>
      </div>
      <label className="block space-y-1">
        <span>{t('Server name')}</span>
        <input required name="name" className={inputClasses} />
      </label>
      <label className="block space-y-1">
        <span>{t('MCP endpoint')}</span>
        <input
          required
          type="url"
          name="url"
          placeholder="https://example.com/mcp"
          className={inputClasses}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Scope scope={scope} setScope={setScope} team={canManageTeam} />
        <select
          aria-label={t('MCP authentication')}
          value={auth}
          onChange={(e) => setAuth(e.target.value === 'api_key' ? 'api_key' : 'none')}
          className={button}
        >
          <option value="none">{t('No authentication')}</option>
          <option value="api_key">{t('Bearer API key')}</option>
        </select>
      </div>
      {auth === 'api_key' && (
        <input
          required
          type="password"
          autoComplete="off"
          name="apiKey"
          aria-label={t('MCP bearer token')}
          placeholder={t('API key or bearer token')}
          className={inputClasses}
        />
      )}
      <Button disabled={busy} size="sm" type="submit">
        {t('Connect MCP')}
      </Button>
    </form>
  )
}
