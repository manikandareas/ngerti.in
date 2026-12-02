// Bot composer redesign for the chat gallery. Prototype only: static choices, nothing is sent.
// A flat input card with its everyday actions, sitting on a bar for the Bot's setup:
// which computer it runs on (or attaching one) and the credentials it may use.
/* eslint-disable complexity, max-lines, max-lines-per-function, @typescript-eslint/no-non-null-assertion, sonarjs/no-nested-functions -- standalone design gallery prototype */
import clsx from 'clsx'
import {
  ArrowUp,
  ChevronDown,
  Cloud,
  FileText,
  FolderOpen,
  Hand,
  History,
  Lock,
  Mic,
  Monitor,
  Plus,
  X,
  Zap,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../../components/ui/menu'

import { BotDictation, useDemoDictation } from './BotDictation'
import './bot-composer.css'

import type { BubbleBot } from './BotBubble'
import type { ReactNode } from 'react'

const COMPUTERS = [
  { id: 'mbp', name: 'MacBook Pro', where: 'This computer', online: true, cloud: false },
  { id: 'box', name: 'Build Box', where: 'Team cloud', online: true, cloud: true },
  { id: 'mini', name: 'Mac mini', where: 'Offline · 2h ago', online: false, cloud: false },
]
const MODELS = [
  { id: 'opus', name: 'Opus' },
  { id: 'sonnet', name: 'Sonnet' },
  { id: 'haiku', name: 'Haiku' },
]
const EFFORTS = ['Low', 'Medium', 'High']
const MODES = {
  ask: { label: 'Request approval', icon: Hand },
  auto: { label: 'Full auto', icon: Zap },
} as const
const TOOLS = [
  { id: 'aws', name: 'AWS · prod', logo: '/aws.svg' },
  { id: 'linear', name: 'Linear', logo: '/linear.svg' },
  { id: 'sentry', name: 'Sentry', logo: '/sentry.svg' },
  { id: 'slack', name: 'Slack', logo: '/slack.svg' },
  { id: 'jira', name: 'Jira', logo: '/jira.svg' },
]

/** A quiet text button for the toolbar and the bar; a menu trigger when wrapped in one. */
const ACTION =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-secondary outline-none transition-colors hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-control data-[popup-open]:bg-state-hover data-[popup-open]:text-primary'

export function BotComposer({
  bot,
  readOnly = false,
  attached = true,
}: {
  bot: BubbleBot
  readOnly?: boolean
  /** Whether the Bot already runs on a computer; without one the bar asks to attach it. */
  attached?: boolean
}) {
  const [computer, setComputer] = useState<string | null>(attached ? 'mbp' : null)
  const [model, setModel] = useState('opus')
  const [effort, setEffort] = useState('High')
  const [mode, setMode] = useState<keyof typeof MODES>('ask')
  const [tools, setTools] = useState(['aws', 'linear', 'sentry'])
  const [files, setFiles] = useState<string[]>([])
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const pc = COMPUTERS.find((c) => c.id === computer)
  const canSend = (text.trim() !== '' || files.length > 0) && Boolean(pc)
  const ModeIcon = MODES[mode].icon
  const voice = useDemoDictation((said, andSend) => {
    if (andSend && pc) {
      setText('')
      setFiles([])
    } else {
      setText((draft) => (draft ? `${draft} ${said}` : said))
      input.current?.focus()
    }
  })

  useEffect(() => {
    const el = input.current

    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${String(Math.min(el.scrollHeight, 200))}px`
  }, [text])

  const send = () => {
    if (!canSend) return
    setText('')
    setFiles([])
  }

  if (readOnly)
    return (
      <div className="bc-shell">
        <div className="bc-card flex items-center gap-2.5 px-4 py-4 text-[13.5px] text-tertiary">
          <Lock className="size-4 shrink-0" aria-hidden />
          Only {bot.name}’s owner can message here.
        </div>
      </div>
    )

  return (
    <div className="bc-shell">
      <div className="bc-card px-2 pb-2 pt-1">
        {voice.phase.kind !== 'idle' ? (
          <div className="pt-1">
            <BotDictation {...voice} />
          </div>
        ) : (
          <>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-2 pt-2.5">
                {files.map((name, i) => (
                  <span
                    key={`${name}-${String(i)}`}
                    className="flex items-center gap-1.5 rounded-lg bg-state-hover py-1 pl-2 pr-1 text-[12px] text-secondary"
                  >
                    <FileText className="size-3.5" aria-hidden />
                    {name}
                    <button
                      type="button"
                      aria-label={`Remove ${name}`}
                      onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                      className="rounded p-0.5 hover:bg-state-selected"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <textarea
              ref={input}
              rows={2}
              value={text}
              placeholder={`Message ${bot.name}…`}
              aria-label={`Message ${bot.name}`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
              className="block w-full resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-6 text-primary outline-none placeholder:text-tertiary"
            />
            <input
              ref={filePicker}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const picked = [...(e.target.files ?? [])].map((f) => f.name)

                setFiles((all) => [...all, ...picked])
                e.target.value = ''
              }}
            />

            <div className="flex items-center gap-1">
              <Menu>
                <MenuTrigger aria-label="Add" className={clsx(ACTION, 'w-8 justify-center px-0')}>
                  <Plus className="size-[18px]" />
                </MenuTrigger>
                <MenuContent side="top">
                  <MenuItem icon={<FileText />} onClick={() => filePicker.current?.click()}>
                    Upload files
                  </MenuItem>
                  <MenuItem icon={<FolderOpen />}>Add a folder</MenuItem>
                  <MenuItem icon={<History />}>Continue a Claude Code session</MenuItem>
                </MenuContent>
              </Menu>

              <Menu>
                <MenuTrigger className={clsx(ACTION, mode === 'auto' && 'text-warning')}>
                  <ModeIcon className="size-4" />
                  <span className="hidden @[420px]/bc:inline">{MODES[mode].label}</span>
                </MenuTrigger>
                <MenuContent side="top" className="w-64">
                  <MenuRadioGroup value={mode} onValueChange={setMode}>
                    <MenuRadioItem value="ask">
                      <Row
                        title="Request approval"
                        hint="Asks before commands that change things."
                      />
                    </MenuRadioItem>
                    <MenuRadioItem value="auto">
                      <Row title="Full auto" hint="Runs everything without asking." />
                    </MenuRadioItem>
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>

              <div className="flex-1" />

              <Menu>
                <MenuTrigger className={clsx(ACTION, 'text-primary')}>
                  {MODELS.find((m) => m.id === model)!.name}
                  <span className="text-tertiary">{effort}</span>
                  <ChevronDown className="size-3.5 text-tertiary" />
                </MenuTrigger>
                <MenuContent side="top" align="end" className="w-52">
                  <MenuRadioGroup value={model} onValueChange={setModel}>
                    <MenuGroupLabel>Model</MenuGroupLabel>
                    {MODELS.map((m) => (
                      <MenuRadioItem key={m.id} value={m.id}>
                        {m.name}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                  <MenuSeparator />
                  <MenuRadioGroup value={effort} onValueChange={setEffort}>
                    <MenuGroupLabel>Effort</MenuGroupLabel>
                    {EFFORTS.map((e) => (
                      <MenuRadioItem key={e} value={e}>
                        {e}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>

              <button
                type="button"
                aria-label="Dictate"
                onClick={voice.start}
                className={clsx(ACTION, 'w-8 justify-center px-0')}
              >
                <Mic className="size-[18px]" />
              </button>
              <button
                type="button"
                aria-label="Send"
                disabled={!canSend}
                title={pc ? undefined : 'Attach a computer first'}
                onClick={send}
                className="bc-send grid size-9 place-items-center rounded-[10px]"
              >
                <ArrowUp className="size-[18px]" strokeWidth={2.25} />
              </button>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 px-2 pb-1.5 pt-[calc(var(--bc-tuck)+6px)]">
        <Menu>
          <MenuTrigger className={clsx(ACTION, !pc && 'bc-attach')}>
            {pc ? (
              <>
                <span className="relative">
                  {pc.cloud ? <Cloud className="size-4" /> : <Monitor className="size-4" />}
                  <span className="absolute -bottom-0.5 -right-0.5 size-1.5 rounded-full bg-success ring-2 ring-[rgb(var(--color-composer-surface))]" />
                </span>
                {pc.name}
              </>
            ) : (
              <>
                <Monitor className="size-4" />
                Attach a computer
              </>
            )}
            <ChevronDown className="size-3.5 opacity-60" />
          </MenuTrigger>
          <MenuContent side="top" className="w-64">
            <MenuGroup>
              <MenuGroupLabel>Run {bot.name} on</MenuGroupLabel>
              {COMPUTERS.map((c) => (
                <MenuItem
                  key={c.id}
                  icon={c.cloud ? <Cloud /> : <Monitor />}
                  selected={c.id === computer}
                  disabled={!c.online}
                  onClick={() => setComputer(c.id)}
                >
                  <Row title={c.name} hint={c.where} />
                </MenuItem>
              ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuItem icon={<Plus />}>Add a cloud computer</MenuItem>
          </MenuContent>
        </Menu>

        <div className="flex-1" />

        <Menu>
          <MenuTrigger className={ACTION}>
            {tools.length === 0 ? 'Connect tools' : 'Tools'}
            <span className="flex -space-x-1">
              {TOOLS.filter((t) => tools.includes(t.id))
                .slice(0, 3)
                .map((t) => (
                  <Logo key={t.id} src={t.logo} />
                ))}
            </span>
            {tools.length > 3 && (
              <span className="text-[12px] text-tertiary">+{tools.length - 3}</span>
            )}
          </MenuTrigger>
          <MenuContent side="top" align="end" className="w-56">
            <MenuGroup>
              <MenuGroupLabel>{bot.name} may use</MenuGroupLabel>
              {TOOLS.map((t) => (
                <MenuCheckboxItem
                  key={t.id}
                  checked={tools.includes(t.id)}
                  onCheckedChange={(on) =>
                    setTools((all) => (on ? [...all, t.id] : all.filter((id) => id !== t.id)))
                  }
                >
                  <span className="flex items-center gap-2">
                    <Logo src={t.logo} />
                    {t.name}
                  </span>
                </MenuCheckboxItem>
              ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuItem icon={<Plus />}>Connect another</MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  )
}

function Row({ title, hint }: { title: string; hint: ReactNode }) {
  return (
    <span className="flex flex-col">
      <span>{title}</span>
      <span className="text-[11.5px] text-tertiary">{hint}</span>
    </span>
  )
}

function Logo({ src }: { src: string }) {
  return (
    <span className="grid size-[18px] place-items-center rounded-[5px] bg-white p-[2px] ring-2 ring-[rgb(var(--color-surface-sheet))]">
      <img src={src} alt="" className="size-full object-contain" />
    </span>
  )
}
