import { randomUUID } from 'expo-crypto'
import { openBrowserAsync } from 'expo-web-browser'
import { useRef, useState } from 'react'
import { Alert, View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useSession, useTeamQuery, useConversations } from '../../api/hooks'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { ProviderIcon } from '../../kit/provider-icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { botAccounts } from '../account/computers'
import { teamPath, keyOf } from '../account/query'
import { Field } from '../connect/fields'

import { pathOf, reload } from './read'

import type { ProactiveSettings } from '../../../../web/src/api/proactive'
import type { Runtime } from '../account/computers'

export function SetupBot({
  id,
  bot,
  message,
  onSent,
}: {
  id?: string
  bot?: string
  message?: string
  onSent?: () => void
}) {
  const session = useSession()
  const [draft, setText] = useState('')
  const text = message ?? draft
  const [busy, setBusy] = useState(false)
  const attempt = useRef<{ key: string; id: string } | undefined>(undefined)
  const offer = useTeamQuery({
    key: keyOf('first-offer', id ?? ''),
    enabled: !!id,
    secret: true,
    read: (api, teamId) =>
      api.get<ProactiveSettings>('/agent/proactive', {
        teamId,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
  })
  const settings = offer.data
  const ready =
    id &&
    settings?.dmChannelId === id &&
    settings.status === 'setup' &&
    settings.chiefBotId === bot &&
    !offer.error &&
    offer.isFetchedAfterMount
      ? settings
      : undefined
  const selection = ready?.managedOffer?.selectionId
  const mobile = copy().mobile
  const web = useServerConfig().data?.webUrl
  const { refetch } = useConversations()
  const words = copy().chat

  async function send() {
    if (!id || !selection || !session || busy || !text.trim()) return
    if (servers.active() !== session.server) return
    const { api, server } = session
    const key = JSON.stringify([id, selection, text.trim()])

    if (attempt.current?.key !== key) attempt.current = { key, id: randomUUID() }
    setBusy(true)
    try {
      await api.send(
        'POST',
        `${pathOf(id, '/channel-messages')}?teamId=${encodeURIComponent(server.teamId)}`,
        { id: attempt.current.id, text: text.trim(), managedSelectionId: selection },
      )
      setText('')
      onSent?.()
      await refetch()
      void reload({ api, server, id }).catch(() => undefined)
    } catch {
      snack.show({ text: words.notSent })
      void offer.refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className="gap-2 px-4 py-2">
      {selection ? (
        <>
          <T className="text-center text-[14px] text-secondary">{mobile.managedNote}</T>
          {message === undefined && (
            <Field
              autoFocus={false}
              editable={!busy}
              label={words.messageHint}
              placeholder={words.messageHint}
              value={text}
              onChangeText={setText}
            />
          )}
          <BigButton
            disabled={busy || !text.trim()}
            onPress={() =>
              Alert.alert(mobile.managed, mobile.managedNote, [
                { text: copy().common.cancel, style: 'cancel' },
                { text: mobile.sendCloud, onPress: () => void send() },
              ])
            }
          >
            {mobile.sendCloud}
          </BigButton>
        </>
      ) : (
        <T className="text-center text-secondary">{words.setup}</T>
      )}
      {ready && id && (
        <FirstAccount
          settings={ready}
          disabled={busy || !!draft}
          onChange={async () => {
            await Promise.all([offer.refetch(), refetch()])
            if (session) void reload({ ...session, id }).catch(() => undefined)
          }}
        />
      )}
      <BigButton
        disabled={busy}
        tone="quiet"
        onPress={async () => {
          if (web) {
            try {
              await openBrowserAsync(web)
            } catch {
              snack.show({ text: copy().common.failed })
            }
          }
          await Promise.all([refetch(), offer.refetch()])
        }}
      >
        {web ? words.setupAction : copy().common.retry}
      </BigButton>
    </View>
  )
}

function FirstAccount({
  settings,
  disabled,
  onChange,
}: {
  settings: ProactiveSettings
  disabled: boolean
  onChange: () => Promise<void>
}) {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const words = copy().mobile
  const query = useTeamQuery({
    key: keyOf('runtimes'),
    enabled: open,
    read: async (api, id) =>
      (await api.get<{ runtimes: Runtime[] }>(`${teamPath(id)}/agent-runtimes`)).runtimes,
  })
  const rows = (query.error ? [] : (query.data ?? [])).flatMap((r) => {
    if (!r.chat?.privateComputer || !session || r.local?.ownerUserId !== session.server.user.id)
      return []

    return botAccounts(r).filter(
      (account) =>
        !settings.setupRuntimeId ||
        (account.id === settings.setupRuntimeId &&
          account.providerConnectionId === settings.setupConnectionId),
    )
  })

  async function introduce(account: (typeof rows)[number]) {
    if (busy || !session || disabled) return
    if (session.server !== servers.active()) return
    setBusy(true)
    try {
      await session.api.send(
        'POST',
        `/agent/proactive/introduction?teamId=${encodeURIComponent(session.server.teamId)}`,
        {
          expectedChiefRevision: settings.chiefRevision,
          expectedSelectionId: settings.managedOffer?.selectionId,
          runtimeId: account.id,
          providerConnectionId: account.providerConnectionId,
        },
      )
      setOpen(false)
    } catch {
      snack.show({ text: words.missingAccount })
    } finally {
      await onChange()
      setBusy(false)
    }
  }

  return (
    <>
      <BigButton disabled={disabled || busy} tone="quiet" onPress={() => setOpen(true)}>
        {words.chooseAccount}
      </BigButton>
      <BottomSheet open={open} title={words.aiAccount} onClose={() => setOpen(false)}>
        {rows.map((r) => {
          const title = [
            r.name,
            r.account,
            r.scope === 'org'
              ? words.orgKey
              : r.scope === 'personal'
                ? words.personalKey
                : words.deviceLogin,
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <Row
              key={JSON.stringify([r.id, r.providerConnectionId])}
              title={title}
              lead={<ProviderIcon of={r.provider} />}
              onPress={
                busy
                  ? undefined
                  : () =>
                      Alert.alert(title, words.introAccount, [
                        { text: copy().common.cancel, style: 'cancel' },
                        { text: words.useAccount, onPress: () => void introduce(r) },
                      ])
              }
            />
          )
        })}
        {!rows.length && (
          <Row
            title={query.isFetching ? words.preparing : copy().common.retry}
            note={
              query.data?.some((r) => r.notReady)
                ? words.provisioning
                : !query.isFetching
                  ? words.missingAccount
                  : undefined
            }
            onPress={() => void query.refetch()}
          />
        )}
      </BottomSheet>
    </>
  )
}
