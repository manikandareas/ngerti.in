import { useEffect, useEffectEvent, useState } from 'react'

import { ArrowRight, CalendarClock, ChartNoAxesColumn, File, Plus } from '../components/code/icons'
import { TaskHome } from '../components/runtime/TaskHome'
import { Button } from '../components/ui/button'

import { ChooseAccount } from './Accounts'
import { Receipt } from './Activity'
import { team } from './billing'
import { Composer } from './Composer'
import { Consent, Limits } from './Consent'
import { FailurePanel } from './Recovery'
import { isFailure, suggestions } from './scenarios'
import { Face } from './Shared'
import { Transcript } from './Transcript'

import type { Demo, Translate } from './scenarios'

function PromptList({ t, pick }: { t: Translate; pick: (index: number) => void }) {
  const items = [
    [File, t('Ringkas penjualan dari CSV', 'Summarize sales from a CSV')],
    [ChartNoAxesColumn, t('Susun prioritas minggu ini', 'Plan my week')],
    [CalendarClock, t('Siapkan agenda rapat', 'Draft a meeting agenda')],
  ] as const

  return (
    <div className="mx-auto mt-6 max-w-[370px] space-y-1">
      {items.map(([Icon, label], index) => (
        <button
          type="button"
          key={label}
          onClick={() => pick(index)}
          className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-secondary hover:bg-state-hover hover:text-main"
        >
          <Icon size={17} className="shrink-0 text-link" />
          <span className="grow">{label}</span>
          <ArrowRight size={15} className="shrink-0 text-tertiary group-hover:text-main" />
        </button>
      ))}
    </div>
  )
}

function pageBehind({ screen, origin, receiptFrom }: Demo) {
  if (screen === 'receipt') return receiptFrom
  if (screen === 'notice' || screen === 'account') return origin

  return screen
}

function ConversationHeader({ demo, canSwitch }: { demo: Demo; canSwitch: boolean }) {
  const { t, task, name, go, screen } = demo
  const heading = task ? t('Task baru', 'New Task') : name
  const privateChat = t('Chat pribadi', 'Private chat')
  const planLabel = t('Paket & pemakaian', 'Plan & usage')

  return (
    <header className="flex min-h-[58px] shrink-0 items-center gap-2 border-b border-line-control/60 px-3 @[520px]:px-5">
      <Face demo={demo} size={32} />
      <div className="min-w-0 grow">
        <h1 className="truncate text-sm font-medium">{heading}</h1>
        <div className="truncate text-xs text-secondary">{task ? team : privateChat}</div>
      </div>
      {canSwitch && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => go(task ? 'chat' : 'task', { task: !task })}
        >
          {task ? <ArrowRight /> : <Plus />}
          <span>{task ? 'Chat' : 'Task'}</span>
        </Button>
      )}
      {!demo.hasSeat ? (
        <Button variant="ghost" size="sm" onClick={() => go('access')}>
          {t('Akses Cloud', 'Cloud access')}
        </Button>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          aria-label={planLabel}
          title={planLabel}
          onClick={() => go('usage', { returnTo: screen })}
        >
          <ChartNoAxesColumn />
          <span className="hidden @[470px]:inline">{planLabel}</span>
        </Button>
      )}
    </header>
  )
}

export function Conversation({ demo }: { demo: Demo }) {
  const { t, screen, go, name, change, task, activeDemo, account } = demo
  const [showDetails, details] = useState(false)
  const behind = pageBehind(demo)
  const working = behind === 'running'
  const result = working || ['done', 'stopped', 'limit'].includes(behind)
  const finish = useEffectEvent(() => go('done', { bill: 'done', activeDemo: false }))

  useEffect(() => {
    if (!activeDemo || !working) return
    const timer = window.setTimeout(finish, 4700)

    return () => window.clearTimeout(timer)
  }, [activeDemo, working])

  const start = () =>
    go('running', {
      sent: demo.draft,
      sentFile: demo.attached,
      draft: '',
      attached: false,
      bill: 'running',
      activeDemo: true,
      settled: false,
    })

  function send() {
    if (account === 'cloud' && !demo.consent) go('notice', { origin: screen, sendOnConsent: true })
    else start()
  }
  const pick = (i: number) => change({ draft: suggestions(t)[i], attached: i === 0 })
  const composer = <Composer demo={demo} submit={send} details={() => details(true)} />
  const welcome = !result && !isFailure(behind)

  return (
    <div className="flex h-full flex-col">
      <ConversationHeader demo={demo} canSwitch={welcome} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[742px] grow flex-col px-4 pb-5 pt-6 @[490px]:px-7">
          {result && <Transcript demo={demo} />}
          {isFailure(behind) && (
            <div className="mt-auto pt-6">
              <FailurePanel key={behind} demo={demo} reason={behind} />
            </div>
          )}
          {welcome && (
            <section className="my-auto text-center">
              {task ? (
                <TaskHome
                  title={t('Apa yang ingin kamu kerjakan?', 'What would you like to work on?')}
                  ready
                  showStarters={false}
                  onPick={() => pick(0)}
                >
                  <div className="mt-6 text-left">{composer}</div>
                </TaskHome>
              ) : (
                <>
                  <div className="flex justify-center">
                    <Face demo={demo} size={84} />
                  </div>
                  <h2 className="mt-3 break-words text-[24px] font-semibold tracking-tight">
                    {t(`Hai, aku ${name}!`, `Hi, I’m ${name}!`)}
                  </h2>
                  <p className="mt-1 text-sm text-secondary">
                    {t('Ada yang bisa kubantu hari ini?', 'What can I help you with today?')}
                  </p>
                </>
              )}
              <PromptList t={t} pick={pick} />
            </section>
          )}
        </div>
        {(!task || !welcome) && (
          <div className="mx-auto w-full max-w-[742px] px-4 pb-5 @[490px]:px-7">{composer}</div>
        )}
      </div>
      {screen === 'notice' && <Consent demo={demo} start={start} />}
      {screen === 'account' && <ChooseAccount demo={demo} />}
      {screen === 'receipt' && <Receipt demo={demo} />}
      {showDetails && <Limits demo={demo} close={() => details(false)} />}
    </div>
  )
}
