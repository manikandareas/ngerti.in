import { ArrowUp, ChevronDown, Cloud, Monitor, SlidersHorizontal } from 'lucide-react'
import { useContext, useEffect, useRef } from 'react'

import { TaskIsland } from '../../components/runtime/TaskIsland'
import { TaskStarters } from '../../components/runtime/TaskStarters'
import { Button } from '../../components/ui/button'
import { MESSAGES } from '../../i18n/messages'

import { accountName, billing, models, useFlow, Night } from './flow'
import { Face } from './Pages'
import { Brand } from './ui'

import type { Account } from './flow'
import type { ReactNode } from 'react'

export function ConversationSurface({
  children,
  title,
  hero = false,
  menu = false,
}: {
  children: ReactNode
  title: string
  hero?: boolean
  menu?: boolean
}) {
  const { data, patch } = useFlow()
  const dark = useContext(Night)

  return (
    <article
      data-surface="chat"
      className="mx-auto flex w-full max-w-[720px] flex-1 flex-col text-sm"
    >
      {!hero && (
        <div className="flex items-center gap-3 border-b border-line-control pb-3">
          <Face size={38} />
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold">{title}</h3>
            <p className="truncate text-xs text-secondary">{data.destination || data.device}</p>
          </div>
        </div>
      )}
      <div className={hero ? 'my-auto py-3' : 'mt-auto pb-2 pt-4'}>
        {hero && !menu && (
          <div className="mb-5 text-center @[460px]:mb-6">
            <TaskIsland
              ready={Boolean(data.draft.trim())}
              dark={dark}
              season={data.season}
              onSeasonChange={(season) => patch({ season })}
            />
            <h3 className="mt-3 text-balance text-[22px] font-semibold leading-tight tracking-tight @[460px]:text-[27px]">
              {title}
            </h3>
          </div>
        )}
        <div className="space-y-3">{children}</div>
      </div>
    </article>
  )
}

export function Popover({
  label,
  close,
  children,
  model = false,
}: {
  label: string
  close: () => void
  children: ReactNode
  model?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !container.current?.contains(event.target) &&
        !event.target.closest('[aria-expanded]')
      )
        close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }

    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)

    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [close])

  return (
    <div
      data-popup={model ? 'model' : 'account'}
      aria-label={label}
      role="group"
      ref={container}
      className={`w-full max-w-[336px] space-y-2 rounded-2xl border border-line-control bg-surface-raised p-2 shadow-[0_5px_20px_rgb(0_0_0/.10)] ${model ? '@[620px]:ml-36' : ''}`}
    >
      <h3 className="px-2 pt-1 text-[13px] font-semibold">{label}</h3>
      {children}
    </div>
  )
}

function ComputerLabel({ compact }: { compact: boolean }) {
  const { data } = useFlow()
  const Icon = data.device === 'Cloud pribadi' ? Cloud : Monitor

  return (
    <span
      className={`ml-auto min-w-0 items-center gap-1.5 pr-2 text-xs text-secondary ${compact ? 'hidden @[640px]:flex' : 'flex'}`}
    >
      <Icon size={15} className="shrink-0" />
      <span className="truncate">{data.device}</span>
    </span>
  )
}

type ComposerProps = {
  account?: Account
  choose?: () => void
  edit?: () => void
  locked?: boolean
  newTask?: boolean
  panel?: string
}

function AccountControl({ account, choose, panel, locked, newTask }: ComposerProps) {
  const flow = useFlow()
  const { data } = flow

  if (!account)
    return (
      <Button
        size="sm"
        variant="secondary"
        className="aria-expanded:bg-state-selected"
        aria-expanded={panel === 'menu'}
        onClick={choose}
      >
        {flow.state === 'empty' ? (
          'Hubungkan akun'
        ) : (
          <>
            Pilih akun <ChevronDown size={13} />
          </>
        )}
      </Button>
    )

  return (
    <button
      disabled={!choose}
      onClick={choose}
      aria-expanded={choose ? panel === 'menu' : undefined}
      className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left enabled:hover:bg-state-hover aria-expanded:bg-state-selected"
    >
      <span className="shrink-0">
        <Brand account={account} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{accountName(account, flow)}</span>
        <span className="block text-xs text-secondary">
          {locked ? 'Tidak tersedia' : billing(account, data.apiKey)}
          {newTask && (
            <span className="block @[460px]:inline @[640px]:hidden">
              <span className="hidden @[460px]:inline"> · </span>
              {data.device}
            </span>
          )}
        </span>
      </span>
      {choose && <ChevronDown size={14} className="shrink-0" />}
    </button>
  )
}

export function Composer(props: ComposerProps) {
  const { account, edit, locked = false, newTask, panel } = props
  const { data, patch, finish } = useFlow()
  const input = useRef<HTMLTextAreaElement>(null)
  const pick = (draft: string) => {
    patch({ draft })
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(draft.length, draft.length)
    })
  }

  return (
    <>
      <div
        data-composer=""
        className="rounded-2xl border border-line-control bg-surface-sheet p-2.5 shadow-sm focus-within:border-line-active"
      >
        <textarea
          ref={input}
          aria-label="Draf pesan"
          value={data.draft}
          onChange={(e) => patch({ draft: e.target.value })}
          placeholder={newTask ? 'Ceritakan tugasmu di sini…' : 'Tulis pesan…'}
          rows={2}
          className="block w-full min-h-[52px] max-h-40 resize-none bg-transparent p-1.5 text-[15px] leading-5 outline-none placeholder:text-secondary [field-sizing:content]"
        />
        <div className="mt-2 flex items-center gap-1">
          <AccountControl {...props} />
          {edit && account && (
            <button
              aria-label="Ubah model"
              aria-expanded={panel === 'model'}
              onClick={edit}
              className="flex shrink-0 items-center gap-1.5 rounded-lg p-2 text-[13px] text-secondary hover:bg-state-hover aria-expanded:bg-state-selected"
            >
              <SlidersHorizontal size={15} />
              <span className="hidden @[400px]:inline">{data.model || models(account)[0]}</span>
              <span className="hidden @[550px]:inline">· {data.effort}</span>
              <ChevronDown size={13} />
            </button>
          )}
          <div className="ml-auto min-w-0">
            {newTask && <ComputerLabel compact={Boolean(account)} />}
          </div>
          <Button
            aria-label="Kirim pesan contoh"
            className="size-8 shrink-0 rounded-full"
            size="sm"
            disabled={!account || locked || !data.draft.trim()}
            onClick={() =>
              finish(
                'Simulasi selesai',
                'Pesan dan draf tetap di galeri. Tidak ada permintaan yang dikirim ke akun AI.',
              )
            }
          >
            <ArrowUp size={16} />
          </Button>
        </div>
      </div>
      {newTask && (
        <div className="min-h-10 pt-1">
          {panel === 'chat' && !data.draft.trim() && (
            <TaskStarters onPick={pick} translate={(key) => MESSAGES.id[key] ?? key} />
          )}
        </div>
      )}
    </>
  )
}
