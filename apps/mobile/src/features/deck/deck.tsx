// Everything that waits on a person, one card at a time, decided with one thumb.
import { useRouter } from 'expo-router'
import { openBrowserAsync } from 'expo-web-browser'
import { useRef, useState } from 'react'
import { View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { snack } from '../../kit/snack'
import { LoadingRows } from '../../kit/state'
import { useOnline } from '../../kit/use-now'
import { prove } from '../../system/lock'

import { Actions } from './actions'
import { Body } from './body'
import { Card } from './card'
import { emptyDraft, toChoice } from './draft'
import { Done, Head, Page } from './page'
import { saveSecrets, secretsOf } from './secret'
import { useDecisions } from './use-decisions'

import type { CardHandle, Way } from './card'
import type { Choice, Decision, SignInAccount } from './decisions'
import type { Draft } from './draft'

const SHOWN = 3

export function Deck({
  first,
  origin,
  unlock,
  onClose,
}: {
  first?: string
  origin?: string
  unlock?: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const { bottom } = useInsets()
  const online = useOnline()
  const active = useServer()
  const web = useServerConfig().data?.webUrl ?? active?.server.origin
  const { decisions, loading, answer, undo, settle, failed } = useDecisions()
  const [front, setFront] = useState(first)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [accounts, setAccounts] = useState<Record<string, SignInAccount>>({})
  const [leaving, setLeaving] = useState(false)
  const card = useRef<CardHandle>(null)
  const words = copy().deck

  // A more urgent card must not push away the one that is being read.
  // An expired notification must not offer an unrelated request in its place.
  const [answeredFirst, setAnsweredFirst] = useState(false)
  const targeting = Boolean(first && !answeredFirst)
  const target =
    decisions.find(({ key }) => key === front) ?? (targeting ? undefined : decisions[0])

  if (target && target.key !== front) setFront(target.key)
  if (!target)
    return (
      <Page title={loading ? '' : targeting ? copy().push.expired : words.done} onClose={onClose}>
        {loading ? <LoadingRows /> : <Done onClose={onClose} missing={targeting} />}
      </Page>
    )
  const item = target
  const pile = [item, ...decisions.filter((other) => other !== item)].slice(0, SHOWN)
  const draft = drafts[item.key] ?? emptyDraft(item)
  const [only, ...others] = item.signIn?.accounts ?? []
  const account = accounts[item.key] ?? (others.length ? undefined : only)
  const failure = failed[item.key]
  const reply = item.source === 'question' ? toChoice(item, draft) : null
  const ready = item.signIn
    ? Boolean(account) && item.signIn.available
    : item.source === 'question'
      ? reply !== null
      : item.source === 'secret'
        ? draft.every(({ text }) => text)
        : true

  function leave(way: Way, choice: Choice, verdict: string) {
    if (leaving) return
    const { key } = item

    setLeaving(true)
    haptics.success()
    const done = () => {
      setLeaving(false)
      setAnsweredFirst(true)
      answer(origin && item.key === first ? { ...item, originId: origin } : item, choice)
      snack.show({
        text: verdict,
        undo: () => {
          if (undo(key)) setFront(key)
        },
      })
    }

    if (card.current) card.current.leave(way, done)
    else done()
  }

  /** The value leaves at once, so there is nothing to undo. */
  async function save() {
    if (!active || leaving) return
    setLeaving(true)
    try {
      await saveSecrets(
        active.api,
        item,
        secretsOf(item).map(({ name }, i) => ({ name, value: draft[i].text })),
      )
    } catch {
      haptics.warning()
      snack.show({ text: words.failed.secret })

      return
    } finally {
      setLeaving(false)
    }
    haptics.success()
    setDrafts(({ [item.key]: _sent, ...rest }) => rest)
    setAnsweredFirst(true)
    settle(item)
    snack.show({ text: words.verdict.saved })
  }

  async function decide(way: Way) {
    const { verdict } = words

    if (way === 'snooze') return leave(way, { kind: 'snooze' }, verdict.snoozed)
    if (way === 'deny')
      return leave(
        way,
        { kind: 'deny' },
        item.source === 'question' || item.source === 'secret' ? verdict.skipped : verdict.denied,
      )
    // Someone else holding this phone must not sign a Bot in to a website.
    if (
      (item.signIn || (unlock && item.key === first)) &&
      !(await prove('approval').catch(() => false))
    )
      return haptics.warning()
    leave(
      way,
      { kind: 'approve', account },
      item.source === 'plan' ? verdict.agreed : verdict.approved,
    )
  }

  return (
    <Page
      title={decisions.length === 1 ? copy().chat.decisionNeeded : words.title(decisions.length)}
      onClose={onClose}
    >
      <View className="mt-3 flex-1 overflow-hidden">
        {pile.map((entry, depth) => (
          <Card
            key={entry.key}
            ref={depth === 0 ? card : undefined}
            depth={depth}
            allowed={entry.swipe}
            locked={!online || leaving || (failure !== undefined && failure !== 'offline')}
            stamps={{
              approve: entry.swipe.approve
                ? entry.source === 'plan'
                  ? words.stamp.plan
                  : words.stamp.approve
                : words.stamp.button,
              deny:
                entry.source === 'question' || entry.source === 'secret' ? words.skip : words.deny,
              snooze: words.snooze,
            }}
            onSwipe={(way) => void decide(way)}
            onRefuse={() => {
              haptics.warning()
              snack.show({ text: words.button })
            }}
          >
            <Head
              item={entry}
              failure={failed[entry.key]}
              moving={depth === 0}
              onWay={depth === 0 ? (way) => void decide(way) : undefined}
            >
              <Body
                item={entry}
                locked={!online || leaving}
                draft={depth === 0 ? draft : emptyDraft(entry)}
                onDraft={(next) => setDrafts((now) => ({ ...now, [entry.key]: next }))}
                onOption={(option) =>
                  leave('approve', { kind: 'reply', choices: [option] }, words.verdict.answered)
                }
                account={account}
                onAccount={(next) => setAccounts((now) => ({ ...now, [entry.key]: next }))}
              />
            </Head>
            {depth === 0 && (
              <View className="mt-5" style={{ paddingBottom: bottom + 8 }}>
                <Actions
                  item={item}
                  failure={failure}
                  online={online}
                  busy={leaving}
                  ready={ready}
                  onWay={(way) => void decide(way)}
                  onSend={() => {
                    if (item.source === 'secret') void save()
                    else if (reply) leave('approve', reply, words.verdict.answered)
                  }}
                  onChat={() => {
                    onClose()
                    router.push(`/chat/${item.sessionId}`)
                  }}
                  onWeb={() => web && void openBrowserAsync(web)}
                  onClear={() => answer(item, { kind: 'deny' })}
                />
              </View>
            )}
          </Card>
        ))}
      </View>
    </Page>
  )
}
