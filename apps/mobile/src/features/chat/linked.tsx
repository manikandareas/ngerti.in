import { useRouter } from 'expo-router'
import {
  ChevronRight,
  FileDiff,
  ListChecks,
  MoreHorizontal,
  Reply,
  Square,
} from 'lucide-react-native'
import { useState } from 'react'
import { Alert, View } from 'react-native'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'

import { ongoing } from './use-linked'

import type { useLinked, Work } from './use-linked'
const rank = (w: Work) =>
  w.status === 'needs_input' || w.status === 'blocked' || w.review?.state === 'blocked'
    ? 0
    : ongoing.has(w.status)
      ? 1
      : 2

export function workLabel(work: Work) {
  const w = copy().mobile
  const state =
    work.status === 'needs_input'
      ? w.needsInput
      : work.status === 'unknown'
        ? w.statusUnknown
        : w[work.status]

  if (work.review?.state === 'blocked') return w.blocked
  if (work.revisionPending) return w.updateQueued
  if (work.delivery === 'pending') return w.returning
  if (work.delivery === 'failed') return w.notDelivered

  return [state, work.queuedFollowUps && w.queueCount(work.queuedFollowUps)]
    .filter(Boolean)
    .join(' · ')
}

export function WorkCard({
  row,
  origin,
  onReply,
  control,
}: {
  row: Work
  origin: string
  onReply?: (row: Work) => void
  control: ReturnType<typeof useLinked>['control']
}) {
  const router = useRouter()
  const words = copy().mobile
  const [pending, setPending] = useState(false)
  const review = row.review
  const resume = review && ['paused', 'blocked'].includes(review.state)
  const title = row.title || words.viewTask
  const act = async (action: string) => {
    if (pending) return
    setPending(true)
    try {
      await control(row, action)
    } finally {
      setPending(false)
    }
  }

  return (
    <View className="mx-5 gap-2">
      {row.handoff && (
        <T className="leading-relaxed text-secondary">{row.handoff.text || words.handoff}</T>
      )}
      <View className="rounded-2xl border border-line-control/70 bg-surface-sunken p-3">
        <Press
          onPress={() =>
            router.push({ pathname: '/chat/[id]', params: { id: row.sessionId, origin } })
          }
          className="min-h-11 flex-row items-center gap-3"
        >
          <Icon of={ListChecks} size={20} className="text-secondary" />
          <View className="flex-1 gap-1">
            <T numberOfLines={2} className="font-semibold">
              {title}
            </T>
            <T
              className={
                rank(row) === 0 ? 'text-[14px] text-status-warning' : 'text-[14px] text-secondary'
              }
            >
              {workLabel(row)}
            </T>
          </View>
          <Icon of={ChevronRight} size={17} className="text-tertiary" />
        </Press>
        {!!row.summary && !row.revisionPending && (
          <T numberOfLines={3} className="mt-2 text-[14px] text-secondary">
            {row.summary}
          </T>
        )}
        <View className="flex-row items-center">
          {row.canReply && onReply && (
            <Press className="min-h-11 flex-row items-center gap-2" onPress={() => onReply(row)}>
              <Icon of={Reply} size={17} className="text-link" />
              <T className="text-[14px] font-medium text-link">{words.revise}</T>
            </Press>
          )}
          <View className="flex-1" />
          {row.mode === 'code' && row.runId && (
            <IconButton
              icon={FileDiff}
              label={copy().code.changes}
              onPress={() => router.push(`/review/${row.sessionId}`)}
            />
          )}
          {review && !['cancelled', 'taken_over', 'done'].includes(review.state) && (
            <IconButton
              icon={MoreHorizontal}
              disabled={pending}
              label={words.details}
              onPress={() =>
                Alert.alert(title, review.outcome ?? review.criteria.join('\n'), [
                  {
                    text: resume ? words.reviewResume : words.reviewPause,
                    onPress: () => void act(resume ? 'resume' : 'pause'),
                  },
                  { text: words.reviewTake, onPress: () => void act('take_over') },
                  {
                    text: words.reviewCancel,
                    style: 'destructive',
                    onPress: () => void act('cancel'),
                  },
                  { text: copy().common.cancel, style: 'cancel' },
                ])
              }
            />
          )}
          {row.canStop && (
            <IconButton
              disabled={pending || row.status === 'stopping'}
              icon={Square}
              label={words.stopTask}
              onPress={() =>
                Alert.alert(words.stopTask, title, [
                  { text: copy().common.cancel, style: 'cancel' },
                  { text: words.stopTask, style: 'destructive', onPress: () => void act('stop') },
                ])
              }
            />
          )}
        </View>
      </View>
    </View>
  )
}

export function TaskMenu({
  feed,
  origin,
  current,
}: {
  feed: ReturnType<typeof useLinked>
  origin: string
  current?: string
}) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const selected = feed.work.find((w) => w.sessionId === current)
  const rows = feed.work
    .filter((w) => !selected || selected.sourceId === w.sourceId)
    .sort((a, b) => rank(a) - rank(b))
  const words = copy().mobile
  const waiting = rows.filter((w) => rank(w) === 0).length

  if (!rows.length && !feed.failed) return null

  return (
    <>
      <Press onPress={() => setOpen(true)} className="mx-5 min-h-11 flex-row items-center gap-2">
        <Icon of={ListChecks} size={17} className="text-secondary" />
        <T numberOfLines={1} className="flex-1 text-[14px] font-medium">
          {selected?.title || words.linked}
        </T>
        <T className="text-[13px] text-secondary">
          {selected
            ? workLabel(selected)
            : [waiting && words.waitingCount(waiting), String(rows.length) + (feed.more ? '+' : '')]
                .filter(Boolean)
                .join(' · ')}
        </T>
        <Icon of={ChevronRight} size={16} className="text-tertiary" />
      </Press>
      <BottomSheet open={open} title={words.linked} onClose={() => setOpen(false)}>
        {rows.map((w) => (
          <Row
            key={w.id}
            title={w.title || words.viewTask}
            note={workLabel(w)}
            onPress={() => {
              setOpen(false)
              if (current === w.sessionId) return
              const route = { pathname: '/chat/[id]' as const, params: { id: w.sessionId, origin } }

              if (current) router.replace(route)
              else router.push(route)
            }}
          />
        ))}
        {feed.failed ? (
          <Row title={copy().common.retry} onPress={feed.retry} />
        ) : (
          feed.more && <Row title={words.earlier} onPress={feed.load} />
        )}
      </BottomSheet>
    </>
  )
}
