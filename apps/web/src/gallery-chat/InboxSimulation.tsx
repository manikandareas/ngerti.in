// The Inbox as the app draws it (QuestionRail + DecisionCard), fed dummy questions of every input kind.
import { useState } from 'react'

import { DecisionCard } from '../views/inbox/DecisionCard'
import { QuestionRail, SnoozedRail } from '../views/inbox/QuestionRail'

import { RedesignInboxPage } from './redesign/InboxPage'

import type { AskContext } from './redesign/AskLine'
import type { AgentConversation, AgentInputRequest } from '../api/agent-types'
import type { InboxQuestion } from '../views/inbox/inboxItems'

const TEAM = 'gallery-team'
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()

const conversation = (
  c: Partial<AgentConversation> & Pick<AgentConversation, 'sessionId' | 'title'>,
) =>
  ({
    firstMessage: '',
    messageCount: 12,
    createdAt: ago(600),
    lastActiveAt: ago(2),
    isOwner: true,
    canManage: true,
    ...c,
  }) as AgentConversation

const ARIA = conversation({
  sessionId: 'bot-aria',
  title: 'Aria',
  avatar: 'aria',
  avatarBackground: 'peach',
  agentRuntime: 'claude-code',
})
const ARIA_TASK = conversation({
  sessionId: 'task-cost-report',
  title: 'Q3 cost report',
  agentRuntime: 'claude-code',
  parentSessionId: 'bot-aria',
})
const BIMA = conversation({
  sessionId: 'bot-bima',
  title: 'Bima Ops',
  avatar: 'bima',
  avatarBackground: 'sky',
  agentRuntime: 'codex',
})
const RELEASE = conversation({
  sessionId: 'task-release',
  title: 'Release v2.4',
  agentRuntime: 'codex',
})

const ask = (r: Omit<AgentInputRequest, 'status'>): AgentInputRequest => ({ ...r, status: 'open' })

const QUESTIONS: InboxQuestion[] = [
  {
    conversation: ARIA,
    request: ask({
      id: 'approval',
      category: 'approval',
      question: 'Publish the Q3 cost report to #finance?',
      body: 'Total spend is **$48.2k**, up 12% from Q2. The draft is in `reports/q3-cost.md`.\n\n- Compute: $31.0k\n- Storage: $9.4k\n- Network: $7.8k',
      options: ['Publish', 'Hold for review'],
      askedAt: ago(3),
    }),
  },
  {
    conversation: ARIA_TASK,
    bot: ARIA,
    request: ask({
      id: 'multi',
      category: 'choice',
      question: 'Which regions should the report cover?',
      body: 'The cost export has data for these regions.',
      options: ['us-east', 'eu-west', 'ap-south'],
      multiSelect: true,
      askedAt: ago(9),
      updatedAt: ago(5),
    }),
  },
  {
    conversation: RELEASE,
    request: ask({
      id: 'form',
      category: 'choice',
      question: 'How should I ship v2.4?',
      body: 'Two decisions before I cut the release.',
      questions: [
        { question: 'Rollout strategy', options: ['All at once', 'Canary 10%', 'Feature flag'] },
        {
          question: 'Who should be notified?',
          options: ['#releases', '#support', 'Customers by email'],
          multiSelect: true,
        },
      ],
      askedAt: ago(14),
    }),
  },
  {
    conversation: RELEASE,
    request: ask({
      id: 'words',
      category: 'question',
      question: 'What should the release notes headline be?',
      body: 'Write one line; I will format the rest.',
      askedAt: ago(20),
    }),
  },
  {
    conversation: BIMA,
    request: ask({
      id: 'secret',
      category: 'credential',
      question: "Needed to read last month's invoices from Stripe.",
      secretName: 'STRIPE_API_KEY',
      askedAt: ago(32),
    }),
  },
  {
    conversation: BIMA,
    request: ask({
      id: 'login',
      category: 'credential',
      question: 'Sign in to the Grafana dashboard to export the latency panel.',
      secretName: 'GRAFANA_LOGIN',
      fields: [
        { name: 'username', label: 'Username' },
        { name: 'password', label: 'Password' },
      ],
      site: 'grafana.example.com',
      askedAt: ago(45),
    }),
  },
  {
    conversation: BIMA,
    request: ask({
      id: 'integration',
      category: 'integration',
      question: 'I need GitHub access to open the fix PR.',
      providers: ['github'],
      askedAt: ago(60),
    }),
  },
]

const SNOOZED: InboxQuestion[] = [
  {
    conversation: ARIA,
    request: ask({
      id: 'snoozed',
      category: 'approval',
      question: 'Archive last year’s reports?',
      options: ['Archive', 'Keep'],
      askedAt: ago(240),
      snoozedUntil: later(20),
    }),
  },
]

// The message each question answers to, quoted above it in the redesign.
const CONTEXT: Record<string, AskContext> = {
  approval: { author: 'You', text: 'Draft the Q3 cost report and share it with finance' },
  multi: { author: 'Mei Chen', text: '@Aria can we split the report by region?' },
  form: { author: 'You', text: 'Cut the v2.4 release today' },
  words: { author: 'You', text: 'Write the release notes too' },
  secret: { author: 'You', text: 'Reconcile last month’s Stripe invoices' },
  login: { author: 'Dimas', text: '@Bima Ops grab the p95 latency panel for the review' },
  integration: { author: 'You', text: 'Fix the flaky upload test and open a PR' },
}

const noLink = () => false
const noop = () => {}

/** The Inbox page with a working list: answering, snoozing or dismissing moves to the next question. */
export function InboxSimulation() {
  const [rows, setRows] = useState(QUESTIONS)
  const [snoozed, setSnoozed] = useState(SNOOZED)
  const [openId, setOpenId] = useState(QUESTIONS[0].request.id)
  const [log, setLog] = useState<string[]>([])
  const [redesign, setRedesign] = useState(false)
  const at = Math.max(
    0,
    rows.findIndex((row) => row.request.id === openId),
  )
  const open = rows.at(at)

  const settle = (line: string, snooze?: InboxQuestion) => {
    if (!open) return
    const next = rows.at(at + 1) ?? rows.at(at - 1)

    setRows(rows.filter((row) => row !== open))
    if (snooze) setSnoozed([...snoozed, snooze])
    if (next) setOpenId(next.request.id)
    setLog([`${open.request.question} → ${line}`, ...log].slice(0, 5))
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex self-start rounded-lg border border-line-control bg-surface-primary p-0.5 text-[12.5px]">
        {(['Actual', 'Redesign'] as const).map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => setRedesign(label === 'Redesign')}
            className={
              redesign === (label === 'Redesign')
                ? 'rounded-md bg-state-selected px-3 py-1 font-medium text-primary'
                : 'rounded-md px-3 py-1 text-tertiary hover:text-secondary'
            }
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex h-[640px] overflow-hidden rounded-xl border border-line-control bg-surface-primary">
        <aside className="w-[min(32%,280px)] min-w-[160px] shrink-0 overflow-y-auto border-r border-line-control/60 px-2.5 py-2">
          <QuestionRail
            rows={rows}
            openId={open?.request.id}
            onSelect={(row) => setOpenId(row.request.id)}
          />
          <SnoozedRail
            rows={snoozed}
            onUnsnooze={(row) => {
              setSnoozed(snoozed.filter((s) => s !== row))
              setRows([{ ...row, request: { ...row.request, snoozedUntil: undefined } }, ...rows])
            }}
          />
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          {open && redesign && (
            <RedesignInboxPage
              key={open.request.id}
              row={open}
              context={CONTEXT[open.request.id]}
              onAnswer={settle}
              onSnooze={(until) =>
                settle(`snoozed until ${until.toLocaleString()}`, {
                  ...open,
                  request: { ...open.request, snoozedUntil: until.toISOString() },
                })
              }
              onDismiss={() => settle('dismissed')}
            />
          )}
          {open && !redesign && (
            <DecisionCard
              key={open.request.id}
              teamId={TEAM}
              conversation={open.conversation}
              bot={open.bot}
              request={open.request}
              keys
              onAnswer={(answer) => settle(JSON.stringify(answer))}
              onSnooze={(until) =>
                settle(`snoozed until ${until.toLocaleString()}`, {
                  ...open,
                  request: { ...open.request, snoozedUntil: until.toISOString() },
                })
              }
              onDismiss={(reason) => settle(reason ? `dismissed: ${reason}` : 'dismissed')}
              onOpenSource={noop}
              onOpenLink={noLink}
            />
          )}
          {!open && (
            <div className="m-auto flex flex-col items-center gap-3 text-[13px] text-tertiary">
              You&apos;re all caught up
              <button
                type="button"
                className="rounded-md border border-line-control px-3 py-1 text-secondary hover:bg-state-hover"
                onClick={() => {
                  setRows(QUESTIONS)
                  setSnoozed(SNOOZED)
                  setOpenId(QUESTIONS[0].request.id)
                }}
              >
                Reset dummy data
              </button>
            </div>
          )}
        </div>
      </div>
      {log.length > 0 && (
        <ul className="rounded-lg border border-dashed border-line-control px-3 py-2 font-mono text-[11.5px] text-tertiary">
          {log.map((line, i) => (
            <li key={i} className="truncate">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
