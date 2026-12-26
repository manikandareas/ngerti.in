// The steps of a reply, and for a Task the words that steer it.
import { useRouter } from 'expo-router'
import {
  Check,
  CircleAlert,
  CornerDownRight,
  ListPlus,
  SquareTerminal,
  GitBranch,
  Folder,
  MessageCircle,
} from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { Row, ActionRow } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { Field } from '../connect/fields'

import { stepWords } from './activity'
import { Queue } from './queue'
import { doing, stopRun } from './run-bar'
import { stepsOf } from './steps'

import type { Chat, Post, Run, Step } from './types'
import type { useChat } from './use-chat'
import type { Decision } from '../deck/decisions'

export function RunSheet({
  children,
  open,
  title,
  steps,
  run,
  onQueue,
  onSteer,
  onStop,
  onClose,
}: {
  children?: React.ReactNode
  open: boolean
  title: string
  steps: readonly Step[]
  /** Missing for a reply that has ended. */
  run?: Run
  /** Only where words can be kept for after this reply. */
  onQueue?: (text: string) => void
  onSteer?: (text: string) => Promise<void>
  onStop: () => Promise<void>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const words = copy().chat
  const said = text.trim()

  async function steer() {
    setSending(true)
    try {
      await onSteer?.(said)
      setText('')
      onClose()
    } catch {
      // The words stay in the field.
      snack.show({ text: words.steerFailed })
    } finally {
      setSending(false)
    }
  }

  return (
    <BottomSheet open={open} title={title} onClose={onClose}>
      {children}
      <View className="px-6 pb-2">
        {(run || !children) && steps.length === 0 && (
          <T className="pb-6 text-secondary">{words.noSteps}</T>
        )}
        <View className="gap-4 pb-6">
          {steps.map((step) => (
            <StepLine key={step.id} step={step} moving={run !== undefined && !run.asks} />
          ))}
        </View>
        {run && onQueue && (
          <>
            <Field
              label={words.steer}
              placeholder={words.steer}
              autoFocus={false}
              autoCapitalize="sentences"
              autoCorrect
              multiline
              editable={!sending}
              value={text}
              onChangeText={setText}
              className="mb-3 max-h-32 min-h-[52px] w-full rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary"
            />
            <View className="flex-row gap-2.5">
              <BigButton
                tone="quiet"
                icon={ListPlus}
                disabled={!said || sending}
                onPress={() => {
                  onQueue(said)
                  setText('')
                  onClose()
                }}
                className="flex-1 px-2"
              >
                {words.queue}
              </BigButton>
              {onSteer && (
                <BigButton
                  icon={CornerDownRight}
                  disabled={!said || sending}
                  onPress={() => void steer()}
                  className="flex-1 px-2"
                >
                  {words.steerNow}
                </BigButton>
              )}
            </View>
          </>
        )}
        {run?.canStop && (
          <Press
            onPress={() => {
              onClose()
              void stopRun(onStop)
            }}
            className="mt-2 min-h-[52px] items-center justify-center"
          >
            <T className="font-medium text-status-danger">{words.stopThis}</T>
          </Press>
        )}
      </View>
    </BottomSheet>
  )
}

function StepLine({ step, moving }: { step: Step; moving: boolean }) {
  const ink = useCSSVariable('--color-primary') as string
  const { kind, label, state } = step
  const note = label ?? (state === 'failed' ? copy().chat.stepFailed : undefined)

  return (
    <View accessible className="flex-row gap-3">
      <View className="mt-0.5 size-[21px] items-center justify-center">
        {state === 'running' && moving ? (
          <ActivityIndicator color={ink} />
        ) : (
          <Icon
            of={state === 'failed' ? CircleAlert : Check}
            size={21}
            className={state === 'failed' ? 'text-status-attention' : 'text-status-success'}
          />
        )}
      </View>
      <View className="min-w-0 flex-1">
        <T className={`leading-snug ${state === 'running' ? '' : 'text-secondary'}`}>
          {stepWords(kind)}
        </T>
        {note && (
          <T numberOfLines={2} className="text-[15px] leading-snug text-tertiary">
            {note}
          </T>
        )}
      </View>
    </View>
  )
}

type Looking = { run?: string; post?: Post }
export function ChatDetails({
  chat,
  data,
  asked,
  looking,
  setLooking,
  steered,
}: {
  chat: Chat
  data: ReturnType<typeof useChat>
  asked: Decision[]
  looking?: Looking
  setLooking: (next?: Looking) => void
  steered?: (text: string) => Promise<void>
}) {
  const router = useRouter()
  const words = copy().chat
  const { runs, queue } = data
  const task = chat.kind === 'task'
  const writable = chat.canWrite && !chat.needsSetup
  const id = chat.id
  const go = (route: `/${string}`) => {
    setLooking(undefined)
    router.push(route)
  }
  const viewed = looking?.run ? runs.find(({ sessionId }) => sessionId === looking.run) : undefined

  return (
    <RunSheet
      open={looking !== undefined}
      title={viewed ? words.runOf(viewed.name) : looking?.post ? words.stepsOf : chat.title}
      steps={viewed?.steps ?? (looking?.post ? stepsOf(looking.post.parts) : [])}
      run={viewed}
      onQueue={task && writable ? (text) => data.send({ text, files: [] }) : undefined}
      onSteer={steered}
      onStop={() => data.stop(viewed?.sessionId)}
      onClose={() => setLooking(undefined)}
    >
      {looking && !looking.post && (
        <>
          {chat.device && (
            <T className="px-6 pb-3 text-[15px] text-secondary">
              {chat.device.online
                ? words.worksOn(chat.device.name)
                : words.asleep(chat.device.name)}
            </T>
          )}
          {asked.length > 0 && (
            <Row
              title={copy().tabs.waiting(asked.length)}
              onPress={() => {
                setLooking(undefined)
                router.push({ pathname: '/deck', params: { key: asked[0].key } })
              }}
            />
          )}
          {runs.length > 1 &&
            runs.map((other) => (
              <Row
                key={other.sessionId}
                title={other.name}
                note={doing(other)}
                lead={<Face of={other.face} size={34} />}
                onPress={() => setLooking({ run: other.sessionId })}
              />
            ))}
          <Queue
            messages={queue}
            onCancel={(message) =>
              void data.unqueue(message).catch(() => snack.show({ text: words.unqueueFailed }))
            }
          />
          {chat.code && (
            <>
              <ActionRow
                icon={GitBranch}
                title={copy().code.changes}
                onPress={() => go(`/review/${id}`)}
              />
              <ActionRow
                icon={Folder}
                title={copy().mobile.files}
                onPress={() => go(`/project/${id}`)}
              />
              <ActionRow
                icon={SquareTerminal}
                title={copy().code.terminal}
                onPress={() => go(`/terminal/${id}`)}
              />
            </>
          )}
          {chat.kind === 'group' && (
            <ActionRow
              icon={MessageCircle}
              title={copy().mobile.all}
              onPress={() => go('/chats')}
            />
          )}
          {task && !chat.code && !viewed && !chat.members.length && !chat.device && (
            <T className="px-6 pb-4 text-secondary">{words.noSteps}</T>
          )}
          {chat.kind === 'group' && !chat.members.length && (
            <T className="px-6 pb-4 text-secondary">{copy().mobile.emptyGroup}</T>
          )}
          {chat.members.map((member) => (
            <Row
              key={member.id}
              lead={<Face of={member.face} size={36} />}
              title={member.name}
              onPress={() => go(`/bot/${member.id}`)}
            />
          ))}
        </>
      )}
    </RunSheet>
  )
}
