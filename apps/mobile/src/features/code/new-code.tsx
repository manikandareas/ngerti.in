import { randomUUID } from 'expo-crypto'
import { useRouter } from 'expo-router'
import { Check, ChevronRight, Folder } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { View } from 'react-native'

import { useSession, useTeamQuery, useConversations } from '../../api/hooks'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Ready } from '../../kit/page'
import { ProviderIcon } from '../../kit/provider-icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { canStartBot, useComputers } from '../account/computers'
import { keyOf, teamPath, statusOf } from '../account/query'
import { live } from '../chat/live'
import { Field } from '../connect/fields'

import { useProjects } from './groups'

import type { SessionConfigState } from '../../../../web/src/api/session-config-types'

function newAttempt(form: string) {
  return { form, id: randomUUID(), streamId: randomUUID(), messageId: randomUUID(), at: Date.now() }
}

type Picker = 'project' | 'runtime' | 'model'

export function NewCode({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const session = useSession()
  const created = useRef<string>(undefined)
  const [pick, setPick] = useState<Picker>()
  const [busy, setBusy] = useState(false)
  const words = copy().mobile
  const close = () => {
    if (!busy) {
      setPick(undefined)
      onClose()
    }
  }

  return (
    <BottomSheet
      open={open}
      title={pick ? words[pick] : words.newCode}
      onClose={close}
      onGone={() => {
        const current = servers.active()

        if (created.current && current && current === session?.server)
          router.push(`/chat/${created.current}`)
        created.current = undefined
      }}
    >
      {open && (
        <Form
          pick={pick}
          onPick={setPick}
          busy={busy}
          setBusy={setBusy}
          onCreated={(id) => {
            created.current = id
            onClose()
          }}
        />
      )}
    </BottomSheet>
  )
}

function Form({
  pick,
  onPick,
  busy,
  setBusy,
  onCreated,
}: {
  pick?: Picker
  onPick: (pick?: Picker) => void
  busy: boolean
  setBusy: (busy: boolean) => void
  onCreated: (id: string) => void
}) {
  const session = useSession()
  const query = useProjects()
  const computers = useComputers()
  const conversations = useConversations()
  const projects = query.data?.filter((p) => !p.archivedAt && !p.unregisteredAt) ?? []
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string>()
  const [runtimeId, setRuntime] = useState<string>()
  const [model, setModel] = useState<string>()
  const [failed, setFailed] = useState(false)
  const attempt = useRef<ReturnType<typeof newAttempt>>(undefined)
  const project = projects.find((p) => p.id === selected)
  const computer = computers.rows.find((c) => c.id === project?.computer.deviceId)
  const choices = computer?.runtimes.filter((r) => canStartBot(r.signIn)) ?? []
  const runtime = choices.find((r) => r.id === (runtimeId ?? project?.settings.defaultRuntimeId))
  const config = useTeamQuery({
    key: keyOf('runtime-model', runtime?.id ?? ''),
    enabled: !!runtime,
    read: (api, teamId) =>
      api.get<SessionConfigState>(
        `${teamPath(teamId)}/agent-runtimes/${encodeURIComponent(runtime!.id)}/model-config`,
      ),
  })
  const option =
    config.data?.status === 'ready' || config.data?.status === 'dormant'
      ? config.data.options.find((o) => o.kind === 'model')
      : undefined
  const requested =
    model ??
    (runtime?.id === project?.settings.defaultRuntimeId
      ? project?.settings.defaultModel
      : undefined)
  const chosen = option?.options.find((o) => o.value === (requested ?? option.currentValue))
  const missing = !!requested && requested !== 'default' && !chosen
  const words = copy().mobile
  const valid = !!(session && project && computer?.awake && runtime && text.trim() && !missing)
  const status = statusOf(query)

  async function start() {
    if (!valid || !session || !runtime || !project || busy || servers.active() !== session.server)
      return
    const { server } = session
    const form = JSON.stringify([
      project.id,
      project.revision,
      runtime.id,
      chosen?.value,
      text.trim(),
    ])

    if (attempt.current?.form !== form) attempt.current = newAttempt(form)
    const { id, streamId, messageId, at } = attempt.current
    const parts = [{ type: 'text' as const, text: text.trim() }]

    setBusy(true)
    setFailed(false)
    try {
      await live.start(
        { ...session, id },
        {
          id,
          streamId,
          teamId: server.teamId,
          messages: [{ id: messageId, role: 'user', parts }],
          runtimeId: runtime.id,
          agentRuntime: runtime.provider,
          launchIntent: 'code',
          workspace: {
            kind: 'folder',
            projectId: project.id,
            projectRevision: project.revision,
            path: project.rootPath,
            selection: { mode: project.settings.workspaceMode ?? 'root' },
          },
          ...(chosen?.value &&
            chosen.value !== 'default' && { initialSessionConfig: { model: chosen.value } }),
        },
        { id: messageId, role: 'user', from: 'user', sender: server.user, parts, at },
      )
      if (servers.active() === server) onCreated(id)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      void conversations.refetch()
    }
  }

  const check = (on: boolean) => (on ? <Icon of={Check} className="text-link" /> : null)

  if (pick === 'project')
    return (
      <>
        {projects.map((p) => (
          <Row
            key={p.id}
            title={p.name}
            note={computers.rows.find((c) => c.id === p.computer.deviceId)?.name}
            end={check(p.id === selected)}
            onPress={() => {
              setSelected(p.id)
              setRuntime(undefined)
              setModel(undefined)
              onPick()
            }}
          />
        ))}
      </>
    )
  if (pick === 'runtime')
    return (
      <>
        {choices.map((r) => (
          <Row
            key={r.id}
            lead={<ProviderIcon of={r.provider} />}
            title={r.name}
            note={computer?.name}
            end={check(r.id === runtime?.id)}
            onPress={() => {
              setRuntime(r.id)
              setModel(undefined)
              onPick()
            }}
          />
        ))}
      </>
    )
  if (pick === 'model')
    return (
      <>
        {option?.options.map((o) => (
          <Row
            key={o.value}
            title={o.name}
            note={o.description}
            end={check(o.value === chosen?.value)}
            onPress={() => {
              setModel(o.value)
              onPick()
            }}
          />
        ))}
      </>
    )

  return (
    <Ready status={status} onRetry={() => void query.refetch()}>
      {!projects.length ? (
        <T className="px-5 pb-5 text-secondary">{copy().code.noProject}</T>
      ) : (
        <>
          <Row
            title={project?.name ?? words.project}
            note={computer?.name}
            lead={<Icon of={Folder} />}
            onPress={busy ? undefined : () => onPick('project')}
          />
          <View className="mx-5 my-2">
            <Field
              multiline
              autoFocus={false}
              autoCapitalize="sentences"
              label={words.prompt}
              placeholder={words.prompt}
              value={text}
              onChangeText={setText}
              editable={!busy}
              className="min-h-28 rounded-[20px] bg-surface-sunken px-4 py-3 text-[17px] text-primary"
            />
          </View>
          {project && (
            <Ready status={computers.status} onRetry={() => void computers.refetch()}>
              <Row
                title={words.runtime}
                note={
                  !computer?.awake
                    ? copy().code.asleep
                    : !choices.length
                      ? copy().newBot.noAgent
                      : (runtime?.name ?? words.chooseRuntime)
                }
                lead={runtime && <ProviderIcon of={runtime.provider} />}
                onPress={!busy && choices.length ? () => onPick('runtime') : undefined}
              />
              <Row
                title={words.model}
                note={missing ? words.missingModel : (chosen?.name ?? copy().bot.usualModel)}
                end={option?.options.length ? <Icon of={ChevronRight} size={16} /> : null}
                onPress={!busy && option?.options.length ? () => onPick('model') : undefined}
              />
            </Ready>
          )}
          {failed && <T className="px-5 py-2 text-status-danger">{copy().common.failed}</T>}
          <BigButton disabled={!valid || busy} className="mx-5 mt-4" onPress={() => void start()}>
            {words.startCode}
          </BigButton>
        </>
      )}
    </Ready>
  )
}
