// Sends the comments back to the Bot, or the change on to GitHub.
import { randomUUID } from 'expo-crypto'
import { Check, Circle, LoaderCircle, X } from 'lucide-react-native'
import { useState } from 'react'
import { TextInput, View } from 'react-native'

import { ApiError } from '../../api/client'
import { useSession } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { Switch } from '../../kit/switch'
import { T } from '../../kit/text'
import { outbox } from '../chat/outbox'

import { asMessage } from './comments'
import { ship, ShipError } from './ship'

import type { Comment } from './comments'
import type { ShipStep } from './ship'
import type { useReview } from './use-review'

const STEPS = ['commit', 'push', 'pull'] as const
const field = 'min-h-[52px] rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary'

/** A branch name out of the title: "Fix the login!" gives "fix-the-login". */
export const branchName = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48)
    .replace(/^-|-$/g, '')

type Problem = { text: string; stale?: true; done: boolean }

function problemOf(error: unknown): Problem {
  const { ship: words, review } = copy()

  if (!(error instanceof ShipError)) return { text: words.failed, done: false }
  if (error.code === 'stale') return { text: review.stale, stale: true, done: false }
  if (error.code === 'needs-branch') return { text: '', done: false }
  const need = words.need[error.need as keyof typeof words.need]

  if (error.code === 'setup') return { text: need ?? words.failed, done: false }

  return { text: [words.partly, need].filter(Boolean).join(' '), done: true }
}

export function ShipSheet({
  open,
  id,
  title,
  review,
  comments,
  onClose,
  onSent,
  onShipped,
}: {
  open: boolean
  id: string
  title: string
  review: Pick<ReturnType<typeof useReview>, 'base' | 'branch' | 'expectedWorkspace'> & {
    revision: string
  }
  comments: readonly Comment[]
  onClose: () => void
  onSent: () => void
  onShipped: (url: string | undefined) => void
}) {
  const words = copy().ship

  return (
    <BottomSheet open={open} title={words.title} onClose={onClose}>
      {comments.length ? (
        <Fix id={id} comments={comments} onSent={onSent} />
      ) : (
        <Ship id={id} title={title} review={review} onShipped={onShipped} />
      )}
    </BottomSheet>
  )
}

function Fix({
  id,
  comments,
  onSent,
}: {
  id: string
  comments: readonly Comment[]
  onSent: () => void
}) {
  const words = copy().ship

  return (
    <View className="gap-5 px-6 pb-2">
      <T className="leading-relaxed text-secondary">{words.fixNote}</T>
      <BigButton
        onPress={async () => {
          try {
            await outbox.add({
              id: randomUUID(),
              streamId: randomUUID(),
              sessionId: id,
              text: asMessage(comments),
              files: [],
              at: Date.now(),
            })
          } catch {
            return snack.show({ text: copy().chat.notSent })
          }
          haptics.success()
          onSent()
        }}
      >
        {words.fix}
      </BigButton>
    </View>
  )
}

function Ship({
  id,
  title,
  review,
  onShipped,
}: {
  id: string
  title: string
  review: Pick<ReturnType<typeof useReview>, 'base' | 'branch' | 'expectedWorkspace'> & {
    revision: string
  }
  onShipped: (url: string | undefined) => void
}) {
  const active = useSession()
  const [session] = useState(active)
  const { base, branch, expectedWorkspace, revision } = review
  const [name, setName] = useState(title)
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState(false)
  const [forked, setForked] = useState(!branch || branch === base)
  const [fork, setFork] = useState(() => branchName(title))
  const [step, setStep] = useState<ShipStep>()
  const [problem, setProblem] = useState<Problem>()
  const words = copy().ship
  const busy = step !== undefined && !problem
  const ready = name.trim() && (!forked || fork.trim())

  async function go() {
    if (!session) return
    setProblem(undefined)
    setStep('commit')
    try {
      const { url } = await ship(
        session,
        {
          sessionId: id,
          expectedWorkspace,
          revision,
          title: name.trim(),
          message: message.trim() || undefined,
          draft,
          newBranch: forked ? fork.trim() : undefined,
        },
        setStep,
      )

      onShipped(url)
    } catch (error) {
      haptics.warning()
      if (error instanceof ShipError && error.code === 'needs-branch') {
        setForked(true)
        setStep(undefined)
      } else {
        setProblem(
          problemOf(error instanceof ApiError || error instanceof ShipError ? error : null),
        )
      }
    }
  }

  return (
    <View className="gap-3 px-6 pb-2">
      <T className="font-mono text-[13px] text-tertiary">
        {words.into(forked ? fork || '…' : (branch ?? ''), base ?? 'main')}
      </T>
      {forked && (
        <>
          <T className="leading-snug text-secondary">{words.branchWhy(base ?? 'main')}</T>
          <TextInput
            value={fork}
            onChangeText={setFork}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
            accessibilityLabel={words.branch}
            placeholder={words.branch}
            className={`${field} font-mono`}
          />
        </>
      )}
      <TextInput
        value={name}
        onChangeText={setName}
        editable={!busy}
        accessibilityLabel={words.name}
        placeholder={words.name}
        className={field}
      />
      <TextInput
        value={message}
        onChangeText={setMessage}
        editable={!busy}
        multiline
        accessibilityLabel={words.message}
        placeholder={words.message}
        className={`${field} max-h-[140px]`}
      />
      <View className="-mx-5">
        <Row
          title={words.draft}
          end={<Switch label={words.draft} on={draft} disabled={busy} onChange={setDraft} />}
        />
      </View>
      {step && <Steps at={step} failed={Boolean(problem)} />}
      {problem && (
        <T accessibilityLiveRegion="assertive" className="leading-snug text-status-danger">
          {problem.text}
        </T>
      )}
      <BigButton disabled={!ready || busy || problem?.stale} onPress={() => void go()}>
        {problem && !problem.stale ? copy().common.retry : draft ? words.goDraft : words.go}
      </BigButton>
    </View>
  )
}

/** The real steps, and the one that failed. */
function Steps({ at, failed }: { at: ShipStep; failed: boolean }) {
  const words = copy().ship.steps
  const now = STEPS.indexOf(at)

  return (
    <View accessibilityLiveRegion="polite" className="gap-2.5 py-2">
      {STEPS.map((step, i) => {
        const [icon, ink] =
          i < now
            ? [Check, 'text-status-success']
            : i > now
              ? [Circle, 'text-tertiary']
              : failed
                ? [X, 'text-status-danger']
                : [LoaderCircle, 'text-primary']

        return (
          <View key={step} className="flex-row items-center gap-3">
            <Icon of={icon} size={20} className={ink} />
            <T className={i > now ? 'text-tertiary' : ''}>{words[step]}</T>
          </View>
        )
      })}
    </View>
  )
}
