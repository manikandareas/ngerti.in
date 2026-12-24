import ArrowUp02Icon from '@hugeicons/core-free-icons/ArrowUp02Icon'
import Attachment01Icon from '@hugeicons/core-free-icons/Attachment01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { useRef } from 'react'

import { ChevronDown, File, Info, Monitor, Square, X } from '../components/code/icons'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'

import { accountName, balance, computerName, team } from './billing'
import { demoFile, isFailure } from './scenarios'
import { AccountMark } from './Shared'

import type { Demo } from './scenarios'

type Props = {
  demo: Demo
  submit: () => void
  details: () => void
}

export function Composer({ demo, submit, details }: Props) {
  const { t, change, account, go, screen, bill, draft, task, attached, name } = demo
  const input = useRef<HTMLTextAreaElement>(null)
  const { credits, hours } = balance(demo)
  const blocked = isFailure(screen) && screen !== 'limit'
  const running = bill === 'running'
  const info = t('Biaya dan batas pemakaian', 'Costs and limits')
  const attach = t('Lampirkan CSV contoh', 'Attach sample CSV')
  const label = task
    ? t('Jelaskan tugasmu', 'Describe your Task')
    : t(`Kirim pesan ke ${name}`, `Message ${name}`)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-secondary">
        <span className="flex items-center gap-1.5">
          <Monitor size={14} />
          {computerName(t, account)}
        </span>
        <span className="hidden @[510px]:inline">·</span>
        <span className="flex basis-full flex-wrap items-center gap-x-1.5 @[510px]:basis-auto">
          {account === 'local'
            ? t('Biaya pribadi', 'Self-funded')
            : t(`${hours} dari ${team}`, `${hours} from ${team}`)}
          {account === 'cloud' && (
            <span>
              · {credits} {t('kredit', 'credits')}
            </span>
          )}
          <Button size="icon-sm" variant="ghost" aria-label={info} title={info} onClick={details}>
            <Info size={15} />
          </Button>
        </span>
      </div>
      <form
        className="composer-surface rounded-[19px] border border-line-control bg-composer p-2.5 shadow-[var(--composer-shadow)]"
        onSubmit={(event) => {
          event.preventDefault()
          if (!blocked && !running && draft.trim()) submit()
        }}
      >
        {attached && (
          <div className="mb-1 flex w-fit max-w-full items-center gap-1.5 rounded-lg bg-surface-sunken py-1 pl-2 pr-1 text-xs">
            <File size={15} className="shrink-0 text-success" />
            <span className="truncate">{demoFile}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('Hapus lampiran', 'Remove attachment')}
              onClick={() => change({ attached: false })}
            >
              <X size={14} />
            </Button>
          </div>
        )}
        <Textarea
          ref={input}
          variant="plain"
          className="block min-h-14 w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-5 outline-none placeholder:text-tertiary"
          rows={2}
          value={draft}
          placeholder={label}
          aria-label={label}
          onChange={(e) => change({ draft: e.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.shiftKey) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            className="shrink-0 px-2"
            disabled={attached}
            aria-label={attach}
            title={attach}
            onClick={() => {
              change({ attached: true })
              input.current?.focus()
            }}
          >
            <HugeiconsIcon icon={Attachment01Icon} size={17} />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={running}
            className="min-w-0 px-1.5"
            onClick={() => go('account', { origin: screen })}
          >
            <span className="size-5 shrink-0">
              <AccountMark account={account} />
            </span>
            <span className="truncate">{accountName(t, account)}</span>
            <ChevronDown size={13} className="shrink-0" />
          </Button>
          {running ? (
            <Button
              type="button"
              size="sm"
              className="ml-auto shrink-0"
              onClick={() => go('stopped', { bill: 'stopped', activeDemo: false })}
            >
              <Square size={14} />
              {t('Stop', 'Stop')}
            </Button>
          ) : (
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim() || blocked}
              className="ml-auto size-8 shrink-0 rounded-full px-0"
              aria-label={t('Kirim', 'Send')}
              title={t('Kirim', 'Send')}
            >
              <HugeiconsIcon icon={ArrowUp02Icon} size={18} strokeWidth={2} />
            </Button>
          )}
        </div>
      </form>
      {bill === 'ready' && account !== 'local' && !blocked && (
        <p className="text-center text-xs leading-[18px] text-tertiary">
          {t(
            'Komputer aktif saat pesan dikirim dan dijeda setelah 15 menit tanpa aktivitas.',
            'Your computer starts on Send and pauses after 15 idle minutes.',
          )}{' '}
          <button
            type="button"
            className="cursor-pointer font-medium text-link hover:underline"
            onClick={details}
          >
            {t('Lihat batas', 'View limits')}
          </button>
        </p>
      )}
    </div>
  )
}
