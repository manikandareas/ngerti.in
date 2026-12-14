import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, Loader2 } from 'lucide-react'

import { t } from '../../i18n'
import { request, withQuery } from '../../workspace-request'

import { Ghost, Loading, POLL_MS, Pill, Quiet, SectionHead } from './parts'
import { PIXEL_ART } from './pixelArt'

import type { OpenPage } from './parts'

/** A ticket as `/agent/boards/activity` lists it. */
type BoardItem = {
  board_id: string
  card_id: string
  key: string
  title: string
  stage?: 'work' | 'review'
  run_status: 'unknown' | 'cancel_requested' | 'running' | 'waiting_deps' | 'queued' | 'blocked'
  session_id: string | null
}


// ─── Board ─────────────────────────────────────────────────────────────────

const RUN_LABEL: Record<BoardItem['run_status'], string> = {
  running: 'Running',
  queued: 'Queued',
  waiting_deps: 'Waiting on another ticket',
  blocked: 'Needs you',
  unknown: 'Outcome unknown',
  cancel_requested: 'Stopping',
}

export function BoardSection({ teamId, page }: { teamId: string; page: OpenPage }) {
  const { data, isError } = useQuery({
    queryKey: ['home-board-activity', teamId],
    queryFn: () =>
      request<{ attention: BoardItem[]; working: BoardItem[] }>(
        withQuery('/agent/boards/activity', { teamId }),
      ),
    refetchInterval: POLL_MS,
  })
  const items = data
    ? [...data.attention, ...data.working.filter((w) => !data.attention.some((a) => a.card_id === w.card_id))]
    : []

  return (
    <section>
      <SectionHead
        title={t('On your Board')}
        hint={
          <button type="button" className="hover:text-primary" onClick={() => page('board')}>
            {t('Open Board')}
          </button>
        }
      />
      {!data && !isError ? (
        <Loading />
      ) : isError ? (
        <Quiet>{t('Could not load the Board')}</Quiet>
      ) : items.length === 0 ? (
        <Ghost
          art={PIXEL_ART.board}
          note={t('No tickets in progress')}
          action={<Pill onClick={() => page('board')}>{t('Open Board')}</Pill>}
        >
          <BoardRows items={sampleTickets()} />
        </Ghost>
      ) : (
        <BoardRows items={items} page={page} />
      )}
    </section>
  )
}

/** Sample rows behind an empty Board section. */
const sampleTickets = (): BoardItem[] => [
  { board_id: '', card_id: 's1', key: 'NGT-214', title: t('Drag tickets between columns'), stage: 'work', run_status: 'blocked', session_id: null },
  { board_id: '', card_id: 's2', key: 'NGT-198', title: t('Move webhooks to the gateway'), stage: 'review', run_status: 'running', session_id: null },
  { board_id: '', card_id: 's3', key: 'NGT-220', title: t('Thread replies drop images'), stage: 'work', run_status: 'running', session_id: null },
]

/** Without `page` the rows only show, as behind an empty section. */
function BoardRows({ items, page }: { items: BoardItem[]; page?: OpenPage }) {
  return (
    <ul className="divide-y divide-line-control/60 rounded-[20px] bg-surface-sunken p-1.5">
      {items.map((item) => {
        const needsYou = item.run_status === 'blocked' || item.run_status === 'unknown'

        return (
          <li key={item.card_id}>
            <button
              type="button"
              onClick={() =>
                page?.(`board/${encodeURIComponent(item.board_id)}/${encodeURIComponent(item.card_id)}`)
              }
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left hover:bg-state-hover"
            >
              {needsYou ? (
                <AlertTriangle className="size-4 shrink-0 text-status-attention" />
              ) : (
                <Loader2 className="size-4 shrink-0 animate-spin text-tertiary" />
              )}
              <span className="shrink-0 font-mono text-[12px] text-tertiary">{item.key}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-primary">{item.title}</span>
              <Ladder stage={item.stage} needsYou={needsYou} />
              <span
                className={clsx(
                  'shrink-0 text-[12px]',
                  needsYou ? 'text-status-attention' : 'text-tertiary',
                )}
              >
                {t(RUN_LABEL[item.run_status])}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Work then Review: the stage a ticket is in, and whether it waits there on the viewer. */
function Ladder({ stage = 'work', needsYou }: { stage?: BoardItem['stage']; needsYou: boolean }) {
  const at = stage === 'review' ? 1 : 0

  return (
    <span className="flex shrink-0 gap-1" title={stage === 'review' ? t('Review') : t('Work')}>
      {[0, 1].map((i) => (
        <span
          key={i}
          className={clsx(
            'h-1.5 w-5 rounded-full',
            i < at
              ? 'bg-status-success'
              : i === at
                ? needsYou
                  ? 'bg-accent-primary'
                  : 'bg-action-primary'
                : 'bg-line-control',
          )}
        />
      ))}
    </span>
  )
}
