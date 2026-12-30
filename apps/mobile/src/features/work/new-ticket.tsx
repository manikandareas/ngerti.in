import { randomUUID } from 'expo-crypto'
import { Check } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { useConversations, useSession } from '../../api/hooks'
import { keys } from '../../api/queries'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { useProjects } from '../code/groups'
import { Field } from '../connect/fields'
import { crew } from '../talk/who'

import { write } from './routines'

import type { Column } from './board'

export function NewTicket({
  board,
  columns,
  initial,
  close,
}: {
  board: string
  columns: Column[]
  initial?: string | null
  close: () => void
}) {
  const session = useSession()
  const bots = crew(useConversations().data ?? []).filter((b) => b.isOwner)
  const projects = useProjects().data?.filter((p) => !p.archivedAt && !p.unregisteredAt) ?? []
  const [id] = useState(() => randomUUID())
  const [column, setColumn] = useState((columns.find((c) => !c.autoStart) ?? columns[0]).id)
  const [title, setTitle] = useState('')
  const [instruction, setInstruction] = useState('')
  const [bot, setBot] = useState('')
  const [project, setProject] = useState(initial ?? '')
  const [priority, setPriority] = useState('none')
  const [busy, setBusy] = useState(false)
  const [picker, pick] = useState<string>()
  const words = copy().mobile
  const target = columns.find((c) => c.id === column)
  const choices = [
    { title: words.column, value: column, onChange: setColumn, options: columns },
    {
      title: words.assign,
      value: bot,
      onChange: setBot,
      options: [
        { id: '', name: words.none },
        ...bots.map((b) => ({ id: b.sessionId, name: b.title })),
      ],
    },
    {
      title: words.project,
      value: project,
      onChange: setProject,
      options: [{ id: '', name: words.none }, ...projects],
    },
    {
      title: words.priority,
      value: priority,
      onChange: setPriority,
      options: (['none', 'low', 'medium', 'high', 'urgent'] as const).map((k) => ({
        id: k,
        name: words[k],
      })),
    },
  ]
  const selected = choices.find((c) => c.title === picker)

  async function save() {
    if (busy || !session || !title.trim() || !target) return
    setBusy(true)
    const error = await write(
      (s) => keys.board(s.id, board),
      (api, teamId) =>
        api.send(
          'POST',
          `/agent/boards/${encodeURIComponent(board)}/cards?teamId=${encodeURIComponent(teamId)}`,
          {
            id,
            column_id: column,
            title: title.trim(),
            instruction: instruction.trim(),
            priority,
            project_id: project || null,
            assignee_agent_id: bot || null,
          },
        ),
      session.server,
    )

    setBusy(false)
    if (error) snack.show({ text: copy().common.failed })
    else close()
  }

  return (
    <BottomSheet
      open
      title={picker ?? words.newTicket}
      onClose={() => {
        if (!busy) {
          if (picker) pick(undefined)
          else close()
        }
      }}
    >
      {selected ? (
        <>
          {selected.options.map((o) => (
            <Row
              key={o.id}
              title={o.name}
              end={o.id === selected.value ? <Icon of={Check} className="text-link" /> : null}
              onPress={() => {
                selected.onChange(o.id)
                pick(undefined)
              }}
            />
          ))}
        </>
      ) : (
        <>
          <View className="gap-2 px-5">
            <Field
              label={words.ticketTitle}
              placeholder={words.ticketTitle}
              value={title}
              maxLength={120}
              editable={!busy}
              onChangeText={setTitle}
            />
            <Field
              autoFocus={false}
              multiline
              label={words.instruction}
              placeholder={words.instruction}
              value={instruction}
              maxLength={12000}
              editable={!busy}
              onChangeText={setInstruction}
            />
          </View>
          {choices.map((c) => (
            <Row
              key={c.title}
              title={c.title}
              note={c.options.find((o) => o.id === c.value)?.name ?? copy().common.failed}
              onPress={busy ? undefined : () => pick(c.title)}
            />
          ))}
          <View className="gap-2 px-5">
            {target?.autoStart && <T className="text-status-warning">{words.autoStart}</T>}
            <BigButton
              disabled={
                busy ||
                !title.trim() ||
                !session ||
                choices.some((c) => !c.options.some((o) => o.id === c.value))
              }
              onPress={() => void save()}
            >
              {words.save}
            </BigButton>
          </View>
        </>
      )}
    </BottomSheet>
  )
}
