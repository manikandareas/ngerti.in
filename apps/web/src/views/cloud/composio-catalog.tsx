import { useState } from 'react'

import { api } from '../../api'
import { Plus } from '../../components/code/icons'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { request } from '../../workspace-request'

import { AppLogo } from './CatalogPicker'
import { Logo } from './ConnectorLogo'
import { featuredApps } from './marketplace'
import { ScopePicker } from './ScopePicker'

import type { Connection, Toolkit } from './marketplace'

export type CatalogActions = {
  path: string
  canManageTeam: boolean
  canConnect: boolean
  busy: boolean
  perform: (action: () => Promise<unknown>) => Promise<void>
}

export function ConnectionActions({
  row,
  actions,
  onDisconnected,
}: {
  row: Connection
  actions: CatalogActions
  onDisconnected?: () => void
}) {
  const { busy, perform, path } = actions
  const [disconnect, setDisconnect] = useState(false)
  const url = `${path}/${row.id}`

  if (row.canManage === false) return null

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => void perform(() => request(`${url}/refresh`, 'POST'))}
      >
        {t('Check status')}
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDisconnect(true)}>
        {t('Disconnect')}
      </Button>
      {disconnect && (
        <ConfirmDialog
          open
          destructive
          title={t('Disconnect {name}', { name: row.label })}
          description={t('Bots using this connection will lose access.')}
          confirmLabel={t('Disconnect')}
          onClose={() => setDisconnect(false)}
          onConfirm={() =>
            perform(async () => {
              await request(url, 'DELETE')
              onDisconnected?.()
            })
          }
        />
      )}
    </>
  )
}

export function Connections({ rows, actions }: { rows: Connection[]; actions: CatalogActions }) {
  return (
    <>
      {rows.map((row) => {
        const app = !row.direct && featuredApps.find((entry) => entry.slug === row.toolkit)

        return (
          <div
            key={row.id}
            className="flex flex-wrap items-center gap-2 border-b border-line-control/55 py-3"
          >
            {app ? <AppLogo app={app} /> : <Logo src={row.logo} name={row.label} />}
            <div className="min-w-0 flex-1 basis-44">
              <div className="truncate text-[13px] text-main">{row.label}</div>
              <div className="mt-1 text-xs text-secondary">
                {row.scope === 'personal' ? t('Personal') : t('Workspace')} ·{' '}
                {row.direct ? t('Custom MCP') : 'Composio'} ·{' '}
                {row.status === 'active' ? t('Connected') : t('Awaiting authorization')}
              </div>
            </div>
            <ConnectionActions row={row} actions={actions} />
          </div>
        )
      })}
    </>
  )
}

export function AddToolkit({ toolkit, actions }: { toolkit: Toolkit; actions: CatalogActions }) {
  const { path, busy, canConnect, canManageTeam, perform } = actions
  const [scope, setScope] = useState<Connection['scope']>('personal')

  if (!canConnect) return null

  return (
    <>
      <ScopePicker
        disabled={busy}
        label={t('Connect as')}
        value={scope}
        onChange={setScope}
        allowTeam={canManageTeam}
      />
      <Button
        size="sm"
        className="[&[data-slot]]:rounded-full"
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
        <Plus size={15} />
        {t('Connect')}
      </Button>
    </>
  )
}

export function CustomMcp({ actions }: { actions: CatalogActions }) {
  const { path, canConnect, canManageTeam, busy, perform } = actions
  const [scope, setScope] = useState<Connection['scope']>('personal')
  const [auth, setAuth] = useState<'none' | 'api_key'>('none')

  if (!canConnect) return null

  return (
    <form
      className="space-y-4 text-[13px] text-main"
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
      <h2 className="text-[16px] font-semibold tracking-[-0.02em]">{t('Add MCP server')}</h2>
      <label className="block space-y-1">
        <span>{t('Server name')}</span>
        <Input required name="name" className="h-9" />
      </label>
      <label className="block space-y-1">
        <span>{t('MCP endpoint')}</span>
        <Input
          required
          type="url"
          name="url"
          placeholder="https://example.com/mcp"
          className="h-9"
        />
      </label>
      <div className="grid gap-4 @[560px]:grid-cols-2">
        <div className="flex flex-col items-start gap-1.5 font-medium">
          {t('Connect as')}
          <ScopePicker
            disabled={busy}
            label={t('Connect as')}
            value={scope}
            onChange={setScope}
            allowTeam={canManageTeam}
          />
        </div>
        <label className="block min-w-0 space-y-1.5 font-medium">
          {t('Authentication')}
          <AppSelect
            value={auth}
            ariaLabel={t('MCP authentication')}
            onValueChange={(v) => setAuth(v === 'api_key' ? 'api_key' : 'none')}
            options={[
              { value: 'none', label: t('No authentication') },
              { value: 'api_key', label: t('Bearer API key') },
            ]}
          />
        </label>
      </div>
      {auth === 'api_key' && (
        <Input
          required
          type="password"
          autoComplete="off"
          name="apiKey"
          aria-label={t('MCP bearer token')}
          placeholder={t('API key or bearer token')}
          className="h-9"
        />
      )}
      <Button disabled={busy} type="submit">
        {t('Connect MCP')}
      </Button>
    </form>
  )
}
