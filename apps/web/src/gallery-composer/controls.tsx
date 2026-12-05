/* eslint-disable max-lines, max-lines-per-function, complexity, sonarjs/no-duplicate-string, sonarjs/cognitive-complexity -- standalone interactive controls for composer redesign gallery */
import { Slider } from '@base-ui/react/slider'
import clsx from 'clsx'
import {
  ArrowUp,
  AtSign,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CornerDownRight,
  CornerUpLeft,
  ExternalLink,
  FileSearch,
  FileText,
  Folder,
  GitBranch,
  HardDrive,
  Hourglass,
  KeyRound,
  Laptop,
  ListOrdered,
  ListPlus,
  Loader2,
  Lock,
  LogIn,
  Mic,
  Monitor,
  Paperclip,
  Pause,
  Plus,
  Rocket,
  Settings2,
  Shield,
  Slash,
  Square,
  Unlock,
  WifiOff,
  X,
  Zap,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AgentProviderIcon, ClaudeCodeIcon, CodexIcon } from '../components/agent/panel/icons'
import { Kbd } from '../components/ui/kbd'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPanel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../components/ui/menu'
import { Tooltip } from '../components/ui/tooltip'
import { useTheme } from '../hooks/useTheme'

import {
  ACCESS_COMPUTERS,
  BASE_REFS,
  COMPUTER_GROUPS,
  CREDENTIAL_OPTIONS,
  EFFORT_STOPS,
  EXISTING_WORKTREES,
  LOCAL_SESSIONS,
  MODEL_OPTIONS,
} from './types'

import type {
  BannerStateId,
  CheckoutMode,
  DemoComputerGroup,
  DemoMentionOption,
  DemoRuntimeOption,
} from './types'
import type { ComposerDemoController } from './useComposerDemo'
import type { ReactNode } from 'react'

export type ControlVisual = 'ghost' | 'pill' | 'rail'

function triggerStyle(visual: ControlVisual, hero = false) {
  if (visual === 'pill') return 'cr-pill'
  if (visual === 'rail') return 'cr-rail-btn'

  return clsx('cr-btn', hero && 'cr-btn-hero')
}

/* ---------- Attachment Menu (+) ---------- */

export function AttachMenuControl({
  demo,
  visual = 'ghost',
  hero = false,
  label,
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  label?: string
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const claudeSessions = LOCAL_SESSIONS.filter((s) => s.source === 'claude-code')
  const codexSessions = LOCAL_SESSIONS.filter((s) => s.source === 'codex')

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          demo.addPickedFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <Menu>
        <MenuTrigger
          aria-label="Add attachment"
          title="Attach files, folder, or local session"
          className={clsx(
            triggerStyle(visual, hero),
            !label && visual === 'ghost' && 'cr-btn-icon',
            !label && visual === 'pill' && 'cr-pill-icon',
          )}
        >
          <Plus className="size-4 shrink-0" strokeWidth={2.1} />
          {label && <span>{label}</span>}
        </MenuTrigger>
        <MenuContent side="top" align="start" className="w-60">
          <MenuSubmenu>
            <MenuSubmenuTrigger
              icon={<Paperclip className="size-3.5" strokeWidth={2} />}
              chevron={<ChevronRight className="size-3.5" strokeWidth={2} />}
            >
              Attach
            </MenuSubmenuTrigger>
            <MenuContent alignOffset={-6} className="w-48">
              <MenuItem
                icon={<FileSearch className="size-3.5" strokeWidth={2} />}
                onClick={() => fileRef.current?.click()}
              >
                Files from computer…
              </MenuItem>
              <MenuItem
                icon={<FileText className="size-3.5" strokeWidth={2} />}
                onClick={() => demo.addSampleFile('file')}
              >
                Sample CSS file
              </MenuItem>
              <MenuItem
                icon={<FileSearch className="size-3.5" strokeWidth={2} />}
                onClick={() => demo.addSampleFile('image')}
              >
                Sample screenshot
              </MenuItem>
              <MenuItem
                icon={<Folder className="size-3.5" strokeWidth={2} />}
                onClick={() => demo.addSampleFile('folder')}
              >
                Folder (design-tokens)
              </MenuItem>
            </MenuContent>
          </MenuSubmenu>
          <MenuSeparator />
          <MenuSubmenu>
            <MenuSubmenuTrigger
              icon={<ClaudeCodeIcon className="size-3.5" />}
              chevron={<ChevronRight className="size-3.5" strokeWidth={2} />}
            >
              Continue Claude Code session
            </MenuSubmenuTrigger>
            <MenuContent alignOffset={-6} className="w-72">
              <div className="flex h-7 items-center gap-2 px-2 text-xs text-tertiary">
                <ClaudeCodeIcon className="size-3.5 shrink-0" />
                <span>Recent local sessions</span>
              </div>
              {claudeSessions.map((s) => (
                <MenuItem key={s.id} onClick={() => demo.attachLocalSession(s)}>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-xs">{s.title}</span>
                    <span className="truncate text-[11px] text-tertiary">
                      {s.subtitle} · {s.updatedAgo}
                    </span>
                  </span>
                </MenuItem>
              ))}
            </MenuContent>
          </MenuSubmenu>
          <MenuSubmenu>
            <MenuSubmenuTrigger
              icon={<CodexIcon className="size-3.5" />}
              chevron={<ChevronRight className="size-3.5" strokeWidth={2} />}
            >
              Continue Codex session
            </MenuSubmenuTrigger>
            <MenuContent alignOffset={-6} className="w-72">
              <div className="flex h-7 items-center gap-2 px-2 text-xs text-tertiary">
                <CodexIcon className="size-3.5 shrink-0" />
                <span>Recent local sessions</span>
              </div>
              {codexSessions.map((s) => (
                <MenuItem key={s.id} onClick={() => demo.attachLocalSession(s)}>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-xs">{s.title}</span>
                    <span className="truncate text-[11px] text-tertiary">
                      {s.subtitle} · {s.updatedAgo}
                    </span>
                  </span>
                </MenuItem>
              ))}
            </MenuContent>
          </MenuSubmenu>
        </MenuContent>
      </Menu>
    </>
  )
}

/* ---------- Authorization Mode (Auto Mode <-> Full Access) ---------- */

export function AuthModeControl({
  demo,
  visual = 'ghost',
  hero = false,
  compact = false,
  short = false,
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  compact?: boolean
  short?: boolean
}) {
  const isFull = demo.authMode === 'full'
  const label = isFull ? (short ? 'Full' : 'Full Access') : short ? 'Auto' : 'Auto Mode'

  return (
    <Menu>
      <MenuTrigger
        aria-label="Authorization mode"
        title="Choose how commands in this task are authorized"
        className={clsx(
          triggerStyle(visual, hero),
          isFull && 'text-warning',
          visual !== 'rail' && 'shrink-0',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {isFull ? (
            <Unlock className="size-3.5 shrink-0" strokeWidth={1.9} />
          ) : (
            <Lock className="size-3.5 shrink-0 opacity-80" strokeWidth={1.9} />
          )}
          <span className={clsx('truncate font-medium', compact && 'cr-cq-auth-label')}>
            {label}
          </span>
        </span>
        <ChevronDown className="size-3 shrink-0 opacity-55" strokeWidth={2} />
      </MenuTrigger>
      <MenuContent side="top" align="start" className="w-64">
        <MenuRadioGroup
          value={demo.authMode}
          onValueChange={(val) => demo.setAuthMode(val)}
        >
          <MenuRadioItem value="auto">
            <span className="flex flex-col">
              <span className="text-xs font-medium">Auto Mode</span>
              <span className="text-[11px] text-tertiary">
                Risky commands ask for your approval
              </span>
            </span>
          </MenuRadioItem>
          <MenuRadioItem value="full">
            <span className="flex flex-col">
              <span className="text-xs font-medium">Full Access</span>
              <span className="text-[11px] text-tertiary">Run every command without asking</span>
            </span>
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}

/* ---------- Runtime & Computer / Device Selector ---------- */

function meterTone(value: number) {
  if (value >= 95) return { bar: 'bg-error', text: 'text-error' }
  if (value >= 80) return { bar: 'bg-warning', text: 'text-warning' }

  return { bar: 'bg-data-1', text: 'text-secondary' }
}

function quotaFillClass(left: number) {
  if (left <= 15) return 'bg-error'
  if (left <= 35) return 'bg-warning'

  return 'bg-data-1'
}

function ComputerMeters({ metrics }: { metrics: DemoComputerGroup['metrics'] }) {
  const rows = [
    ['CPU', metrics.cpu],
    ['MEM', metrics.memory],
    ['DISK', metrics.disk],
  ] as const

  return (
    <span className="mt-2 grid grid-cols-3 gap-2.5">
      {rows.map(([label, value]) => (
        <span key={label}>
          <span className="flex justify-between gap-1 text-[10px] text-tertiary">
            <span>{label}</span>
            <span className={clsx('text-[10.5px] tabular-nums', meterTone(value).text)}>
              {value}%
            </span>
          </span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-sunken">
            <span
              className={clsx('block h-full rounded-full', meterTone(value).bar)}
              style={{ width: `${String(value)}%` }}
            />
          </span>
        </span>
      ))}
    </span>
  )
}

function QuotaMicroBar({
  runtime,
  showReset = true,
}: {
  runtime: DemoRuntimeOption
  showReset?: boolean
}) {
  if (runtime.quotaLeft === undefined) return null
  const fill = quotaFillClass(runtime.quotaLeft)

  return (
    <Tooltip
      content={
        <span className="flex flex-col gap-0.5">
          {(runtime.quotaDetail ?? [`${String(runtime.quotaLeft)}% remaining`]).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      }
    >
      <span className="inline-flex shrink-0 items-center gap-1.5">
        <span
          role="progressbar"
          aria-label="Usage remaining"
          aria-valuenow={runtime.quotaLeft}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 w-8 shrink-0 overflow-hidden rounded-full bg-surface-sunken"
        >
          <span
            className={clsx('block h-full rounded-full', fill)}
            style={{ width: `${String(runtime.quotaLeft)}%` }}
          />
        </span>
        {showReset && runtime.quotaReset && (
          <span className="cr-cq-reset whitespace-nowrap text-[11px] tabular-nums text-tertiary">
            {runtime.quotaReset}
          </span>
        )}
      </span>
    </Tooltip>
  )
}

const STATUS_DOT: Record<DemoRuntimeOption['status'], { color: string; label: string }> = {
  ready: { color: 'bg-success', label: 'Computer online · runtime ready' },
  signIn: { color: 'bg-warning', label: 'Computer online · runtime needs sign-in' },
  offline: { color: 'bg-error', label: 'Computer offline' },
}

export function RuntimeDeviceControl({
  demo,
  visual = 'ghost',
  hero = false,
  showQuota = true,
  compactLabel = false,
  align = 'start',
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  showQuota?: boolean
  compactLabel?: boolean
  align?: 'start' | 'end'
}) {
  const rt = demo.selectedRuntime
  const dot = rt ? STATUS_DOT[rt.status] : null
  const displayLabel = rt ? (compactLabel ? rt.computerName : rt.label) : null

  return (
    <Menu>
      <MenuTrigger
        aria-label={rt ? `Runtime: ${rt.label}` : 'Attach a computer'}
        className={clsx(
          triggerStyle(visual, hero),
          !rt && 'text-link hover:text-link',
          visual !== 'rail' && 'min-w-0 max-w-full',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {rt ? (
            <>
              <AgentProviderIcon provider={rt.provider} className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{displayLabel}</span>
              {showQuota && (
                <QuotaMicroBar runtime={rt} showReset={visual !== 'rail' && !compactLabel} />
              )}
              {dot && (
                <span
                  role="img"
                  aria-label={dot.label}
                  title={dot.label}
                  className={clsx('size-1.5 shrink-0 rounded-full', dot.color)}
                />
              )}
            </>
          ) : (
            <>
              <Monitor className="size-3.5 shrink-0" strokeWidth={1.9} />
              <span className="truncate font-medium">Attach a computer</span>
            </>
          )}
        </span>
        <ChevronDown className="size-3 shrink-0 opacity-55" strokeWidth={2} />
      </MenuTrigger>
      <MenuContent side="top" align={align} className="w-72">
        <MenuGroup>
          <MenuGroupLabel>Computers &amp; runtimes</MenuGroupLabel>
          {COMPUTER_GROUPS.map((group) => {
            const isCurrentGroup = group.runtimes.some((r) => r.id === demo.runtimeId)
            const BoxIcon = group.kind === 'local' ? Laptop : Box
            const readyList = group.runtimes.filter((r) => r.status !== 'signIn')
            const signInList = group.runtimes.filter((r) => r.status === 'signIn')

            if (!group.online) {
              return (
                <MenuItem
                  key={group.id}
                  disabled
                  icon={<BoxIcon className="size-4" />}
                  hint="Offline"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-secondary">{group.name}</span>
                    <span className="truncate text-[11px] text-tertiary">
                      {group.sharedBy ?? group.where}
                    </span>
                  </span>
                </MenuItem>
              )
            }

            return (
              <MenuSubmenu key={group.id}>
                <MenuSubmenuTrigger
                  className="py-2.5"
                  chevron={<ChevronRight className="size-3" />}
                >
                  <span className="flex w-full items-start gap-2.5">
                    <BoxIcon className="mt-0.5 size-4 shrink-0 text-tertiary" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{group.name}</span>
                        {isCurrentGroup && <Check className="size-3 shrink-0" />}
                        <span className="ml-auto text-[10.5px] text-tertiary">{group.where}</span>
                      </span>
                      <ComputerMeters metrics={group.metrics} />
                    </span>
                  </span>
                </MenuSubmenuTrigger>
                <MenuContent alignOffset={-6} className="w-72">
                  <p className="truncate px-2.5 pb-0.5 pt-1.5 text-xs font-medium">{group.name}</p>
                  <p className="px-2.5 pb-2 text-[10.5px] text-tertiary">
                    {group.metrics.capacity}
                  </p>
                  {readyList.map((item) => (
                    <MenuItem
                      key={item.id}
                      selected={item.id === demo.runtimeId}
                      icon={<AgentProviderIcon provider={item.provider} className="size-3.5" />}
                      onClick={() => {
                        demo.setRuntimeId(item.id)
                        demo.notify(`Switched runtime to ${item.label}`)
                      }}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-xs">{item.label}</span>
                        {item.quotaLeft !== undefined && (
                          <span className="text-[10.5px] tabular-nums text-tertiary">
                            {String(item.quotaLeft)}% left · resets in {item.quotaReset}
                          </span>
                        )}
                      </span>
                    </MenuItem>
                  ))}
                  {signInList.length > 0 && (
                    <>
                      <MenuSeparator />
                      <MenuSubmenu>
                        <MenuSubmenuTrigger chevron={<ChevronRight className="size-3" />}>
                          <span className="flex items-center gap-2 text-secondary">
                            <LogIn className="size-3.5" />
                            Sign in to another runtime…
                          </span>
                        </MenuSubmenuTrigger>
                        <MenuContent alignOffset={-6} className="w-60">
                          {signInList.map((item) => (
                            <MenuItem
                              key={item.id}
                              icon={
                                <AgentProviderIcon provider={item.provider} className="size-3.5" />
                              }
                              hint="Sign in"
                              onClick={() => demo.notify(`Opened sign-in for ${item.label}`)}
                            >
                              {item.label}
                            </MenuItem>
                          ))}
                        </MenuContent>
                      </MenuSubmenu>
                    </>
                  )}
                </MenuContent>
              </MenuSubmenu>
            )
          })}
        </MenuGroup>
        <MenuSeparator />
        {demo.context === 'bot' && rt && (
          <MenuItem
            icon={<Monitor className="size-3.5" />}
            onClick={() => {
              demo.setRuntimeId(null)
              demo.notify('Detached computer (preview unattached Bot state)')
            }}
          >
            Detach computer
          </MenuItem>
        )}
        <MenuItem
          icon={<Plus className="size-3.5" />}
          onClick={() => demo.notify('Opened Add new runtime setup')}
        >
          Add new runtime
        </MenuItem>
        <MenuItem
          icon={<Settings2 className="size-3.5" />}
          onClick={() => demo.notify('Opened Settings → Computers')}
        >
          Manage computers and runtimes
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/* ---------- Model, Effort Slider & Fast/Ultrafast Selector ---------- */

const KNOB = 24
const stopPos = (fraction: number) =>
  `calc(${String(KNOB / 2)}px + (100% - ${String(KNOB)}px) * ${String(fraction)})`

export function ModelEffortControl({
  demo,
  visual = 'ghost',
  hero = false,
  align = 'end',
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const model = demo.selectedModel
  const effortIndex = Math.max(
    0,
    EFFORT_STOPS.findIndex((s) => s.value === demo.effort),
  )
  const effortLabel = EFFORT_STOPS[effortIndex]?.label ?? 'High'
  const fraction = effortIndex / Math.max(1, EFFORT_STOPS.length - 1)
  const latestModels = MODEL_OPTIONS.filter((m) => m.group === 'latest')
  const moreModels = MODEL_OPTIONS.filter((m) => m.group === 'more')

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <Tooltip
        disabled={open}
        content={
          <span className="flex items-center gap-2">
            Select model &amp; effort <Kbd combo="ctrl+shift+m" />
          </span>
        }
      >
        <MenuTrigger
          aria-label={`Model settings: ${model.shortName} ${effortLabel}`}
          className={clsx(
            triggerStyle(visual, hero),
            visual !== 'rail' && 'min-w-0 max-w-56 text-primary',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {demo.fastMode === 'ultrafast' && (
              <Rocket
                aria-hidden
                className="size-3.5 shrink-0 text-status-attention"
                strokeWidth={1.9}
                fill="currentColor"
              />
            )}
            {demo.fastMode === 'on' && (
              <Zap
                aria-hidden
                className="size-3.5 shrink-0 text-status-attention"
                strokeWidth={1.9}
                fill="currentColor"
              />
            )}
            <span className="truncate font-medium text-primary">{model.shortName}</span>
            {model.supportsEffort && (
              <span className="cr-cq-effort shrink-0 text-tertiary">{effortLabel}</span>
            )}
          </span>
          <ChevronDown className="size-3 shrink-0 text-tertiary" strokeWidth={2} />
        </MenuTrigger>
      </Tooltip>
      <MenuPanel
        side="top"
        align={align}
        className="w-72"
        footer={
          <div className="cr-divider-t px-3 pb-3 pt-2">
            <div className="flex h-7 items-center gap-1.5">
              <span className="text-[11.5px] text-tertiary">Effort</span>
              <span className="text-[13px] font-medium text-status-attention">{effortLabel}</span>
              <span className="flex-1" />
              {model.supportsFast && (
                <Tooltip content={demo.fastMode === 'on' ? 'Fast mode on' : 'Fast mode'}>
                  <button
                    type="button"
                    aria-label="Toggle fast mode"
                    aria-pressed={demo.fastMode === 'on'}
                    disabled={demo.modelLocked}
                    onClick={() => demo.setFastMode(demo.fastMode === 'on' ? 'off' : 'on')}
                    className={clsx(
                      'cr-press flex size-7 items-center justify-center rounded-md hover:bg-state-hover disabled:opacity-40',
                      demo.fastMode === 'on' ? 'text-status-attention' : 'text-tertiary',
                    )}
                  >
                    <Zap
                      size={15}
                      strokeWidth={1.7}
                      fill={demo.fastMode === 'on' ? 'currentColor' : 'none'}
                    />
                  </button>
                </Tooltip>
              )}
              {model.supportsUltrafast && (
                <Tooltip
                  content={demo.fastMode === 'ultrafast' ? 'Ultrafast mode on' : 'Ultrafast mode'}
                >
                  <button
                    type="button"
                    aria-label="Toggle ultrafast mode"
                    aria-pressed={demo.fastMode === 'ultrafast'}
                    disabled={demo.modelLocked}
                    onClick={() =>
                      demo.setFastMode(demo.fastMode === 'ultrafast' ? 'off' : 'ultrafast')
                    }
                    className={clsx(
                      'cr-press flex size-7 items-center justify-center rounded-md hover:bg-state-hover disabled:opacity-40',
                      demo.fastMode === 'ultrafast' ? 'text-status-attention' : 'text-tertiary',
                    )}
                  >
                    <Rocket
                      size={15}
                      strokeWidth={1.7}
                      fill={demo.fastMode === 'ultrafast' ? 'currentColor' : 'none'}
                    />
                  </button>
                </Tooltip>
              )}
            </div>
            <Slider.Root
              aria-label="Reasoning effort"
              value={effortIndex}
              min={0}
              max={EFFORT_STOPS.length - 1}
              step={1}
              thumbAlignment="edge"
              disabled={demo.modelLocked}
              onValueChange={(value) => {
                const next = EFFORT_STOPS[value]

                demo.setEffort(next.value)
              }}
              className="mt-1.5 data-[disabled]:opacity-50"
            >
              <Slider.Control className="relative h-6 cursor-pointer touch-none select-none">
                <Slider.Track className="relative h-full w-full rounded-full bg-surface-sunken">
                  <span
                    className="absolute inset-y-0 left-0 rounded-l-full bg-status-attention/85"
                    style={{ width: stopPos(fraction) }}
                  />
                  {EFFORT_STOPS.map((stop, idx) => (
                    <span
                      key={stop.value}
                      aria-hidden
                      className={clsx(
                        'absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full',
                        idx <= effortIndex ? 'bg-white/50' : 'bg-line-control',
                      )}
                      style={{ left: stopPos(idx / (EFFORT_STOPS.length - 1)) }}
                    />
                  ))}
                  <Slider.Thumb className="size-6 rounded-full border border-black/10 bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-status-attention/60" />
                </Slider.Track>
              </Slider.Control>
            </Slider.Root>
            {demo.modelLocked && (
              <p className="mt-2 text-[11px] text-tertiary">
                Only the owner can change model settings.
              </p>
            )}
          </div>
        }
      >
        <MenuGroup>
          <MenuGroupLabel className="text-xs font-normal normal-case tracking-normal">
            Select model
          </MenuGroupLabel>
          {latestModels.map((item) => (
            <Tooltip key={item.id} content={item.description} side="right" triggerClassName="grid">
              <MenuCheckboxItem
                checked={item.id === demo.modelId}
                disabled={demo.modelLocked}
                onCheckedChange={() => {
                  demo.setModelId(item.id)
                  if (!item.supportsUltrafast && demo.fastMode === 'ultrafast') {
                    demo.setFastMode('off')
                  }
                  setOpen(false)
                }}
              >
                <span className="flex w-full items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {item.hotkey && <Kbd combo={item.hotkey} />}
                </span>
              </MenuCheckboxItem>
            </Tooltip>
          ))}
        </MenuGroup>
        {moreModels.length > 0 && (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel className="text-xs font-normal normal-case tracking-normal">
                More models
              </MenuGroupLabel>
              {moreModels.map((item) => (
                <MenuCheckboxItem
                  key={item.id}
                  checked={item.id === demo.modelId}
                  disabled={demo.modelLocked}
                  onCheckedChange={() => {
                    demo.setModelId(item.id)
                    setOpen(false)
                  }}
                >
                  <span className="truncate">{item.name}</span>
                </MenuCheckboxItem>
              ))}
            </MenuGroup>
          </>
        )}
      </MenuPanel>
    </Menu>
  )
}

/* ---------- Credentials / Tools Selector (Shield) ---------- */

export function CredentialsControl({
  demo,
  visual = 'ghost',
  hero = false,
  showLabel = false,
  showLogos = false,
  align = 'end',
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  showLabel?: boolean
  showLogos?: boolean
  align?: 'start' | 'end'
}) {
  const { resolved: theme } = useTheme()
  const [open, setOpen] = useState(false)
  const selected = CREDENTIAL_OPTIONS.filter((c) => demo.credentialIds.includes(c.id))
  const total = CREDENTIAL_OPTIONS.length
  const count = selected.length

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) demo.clearUnseenCreds()
      }}
    >
      <MenuTrigger
        aria-label={`Credentials (${String(count)}/${String(total)} selected)`}
        title={`Credentials & Tools (${String(count)}/${String(total)} selected)`}
        className={clsx(triggerStyle(visual, hero), 'relative shrink-0')}
      >
        <span className="flex items-center gap-1.5">
          <Shield className="size-3.5 shrink-0" strokeWidth={1.9} />
          {showLabel && <span>{demo.context === 'bot' ? 'Tools' : 'Credentials'}</span>}
          {showLogos && selected.length > 0 ? (
            <span className="cr-logo-stack">
              {selected.slice(0, 3).map((cred) => (
                <span key={cred.id} className="cr-logo-badge">
                  <img src={theme === 'light' ? cred.logoLight : cred.logoDark} alt="" />
                </span>
              ))}
              {count > 3 && (
                <span className="pl-1.5 text-[11px] tabular-nums text-tertiary">
                  +{String(count - 3)}
                </span>
              )}
            </span>
          ) : (
            <span className="text-[11.5px] tabular-nums leading-none">{count}</span>
          )}
        </span>
        {visual === 'rail' && <ChevronRight className="size-3 opacity-50" />}
        {demo.unseenCreds && visual !== 'rail' && !showLogos && (
          <span aria-hidden className="cr-unseen-dot" />
        )}
      </MenuTrigger>
      <MenuContent side="top" align={align} className="w-72">
        <div className="cr-divider-b mb-1.5 flex items-center gap-2 px-2 pb-2 pt-1">
          <Shield className="size-3.5 text-tertiary" strokeWidth={1.8} />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-main">Credentials &amp; tools</div>
            <div className="text-[11px] tabular-nums text-tertiary">
              {count}/{total} selected
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex size-6 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-main"
            aria-label="Close"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div className="cr-divider-b mb-1 flex items-center gap-2 px-2 pb-1.5">
          <button
            type="button"
            disabled={count === total}
            onClick={() => demo.setCredentialIds(CREDENTIAL_OPTIONS.map((c) => c.id))}
            className="text-[11.5px] text-link hover:underline disabled:text-tertiary disabled:no-underline"
          >
            Select all
          </button>
          <span className="text-[11px] text-tertiary">·</span>
          <button
            type="button"
            disabled={count === 0}
            onClick={() => demo.setCredentialIds([])}
            className="text-[11.5px] text-secondary hover:text-main hover:underline disabled:text-tertiary disabled:no-underline"
          >
            Clear all
          </button>
        </div>
        {CREDENTIAL_OPTIONS.map((cred) => {
          const checked = demo.credentialIds.includes(cred.id)

          return (
            <MenuCheckboxItem
              key={cred.id}
              checked={checked}
              onCheckedChange={(on) =>
                demo.setCredentialIds(
                  on
                    ? [...demo.credentialIds, cred.id]
                    : demo.credentialIds.filter((id) => id !== cred.id),
                )
              }
            >
              <span className="flex w-full min-w-0 items-center gap-2">
                <img
                  src={theme === 'light' ? cred.logoLight : cred.logoDark}
                  alt=""
                  className="cr-logo-menu"
                />
                <span className="min-w-0 flex-1 truncate">{cred.label}</span>
                <span className="shrink-0 text-[10.5px] text-tertiary">{cred.scope}</span>
                {cred.isNew && <span className="shrink-0 text-[10px] text-link">New</span>}
              </span>
            </MenuCheckboxItem>
          )
        })}
      </MenuContent>
    </Menu>
  )
}

/* ---------- Computers Access Selector (Laptop) ---------- */

export function ComputersAccessControl({
  demo,
  visual = 'ghost',
  hero = false,
  showLabel = false,
  align = 'end',
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
  showLabel?: boolean
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const total = ACCESS_COMPUTERS.length
  const count = demo.accessComputerIds.length

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) demo.clearUnseenDevices()
      }}
    >
      <MenuTrigger
        aria-label={`Computers (${String(count)}/${String(total)} selected)`}
        title={`Accessible computers (${String(count)}/${String(total)} selected)`}
        className={clsx(triggerStyle(visual, hero), 'relative shrink-0')}
      >
        <span className="flex items-center gap-1.5">
          <Laptop className="size-3.5 shrink-0" strokeWidth={1.85} />
          {showLabel && <span>Computers</span>}
          <span className="text-[11.5px] tabular-nums leading-none">{count}</span>
        </span>
        {visual === 'rail' && <ChevronRight className="size-3 opacity-50" />}
        {demo.unseenDevices && visual !== 'rail' && <span aria-hidden className="cr-unseen-dot" />}
      </MenuTrigger>
      <MenuContent side="top" align={align} className="w-72">
        <div className="cr-divider-b mb-1.5 flex items-center gap-2 px-2 pb-2 pt-1">
          <Laptop className="size-3.5 text-tertiary" strokeWidth={1.8} />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-main">Computers</div>
            <div className="text-[11px] tabular-nums text-tertiary">
              {count}/{total} selected
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex size-6 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-main"
            aria-label="Close"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div className="cr-divider-b mb-1 flex items-center gap-2 px-2 pb-1.5">
          <button
            type="button"
            disabled={count === total}
            onClick={() => demo.setAccessComputerIds(ACCESS_COMPUTERS.map((d) => d.id))}
            className="text-[11.5px] text-link hover:underline disabled:text-tertiary disabled:no-underline"
          >
            Select all
          </button>
          <span className="text-[11px] text-tertiary">·</span>
          <button
            type="button"
            disabled={count === 0}
            onClick={() => demo.setAccessComputerIds([])}
            className="text-[11.5px] text-secondary hover:text-main hover:underline disabled:text-tertiary disabled:no-underline"
          >
            Clear all
          </button>
        </div>
        {ACCESS_COMPUTERS.map((dev) => {
          const checked = demo.accessComputerIds.includes(dev.id)

          return (
            <MenuCheckboxItem
              key={dev.id}
              checked={checked}
              onCheckedChange={(on) =>
                demo.setAccessComputerIds(
                  on
                    ? [...demo.accessComputerIds, dev.id]
                    : demo.accessComputerIds.filter((id) => id !== dev.id),
                )
              }
            >
              <span className="flex w-full min-w-0 items-center gap-2">
                {dev.cloud ? (
                  <Cloud className="size-3.5 shrink-0 text-tertiary" />
                ) : (
                  <Monitor className="size-3.5 shrink-0 text-tertiary" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs text-main">{dev.label}</span>
                  <span className="block truncate text-[11px] text-tertiary">{dev.sublabel}</span>
                </span>
                {dev.isNew && <span className="shrink-0 text-[10px] text-link">New</span>}
              </span>
            </MenuCheckboxItem>
          )
        })}
      </MenuContent>
    </Menu>
  )
}

/* ---------- Project Checkout / Workspace Control (redesigned popover replacing raw <select>) ---------- */

function checkoutSummary(demo: ComposerDemoController) {
  if (demo.checkoutMode === 'root') return 'Current checkout'
  if (demo.checkoutMode === 'worktree') return `Worktree · ${demo.baseRef}`
  const existing = EXISTING_WORKTREES.find((w) => w.path === demo.existingWorktree)

  return existing?.branch ?? 'Existing worktree'
}

export function ProjectCheckoutPicker({
  demo,
  visual = 'ghost',
  hero = false,
}: {
  demo: ComposerDemoController
  visual?: ControlVisual
  hero?: boolean
}) {
  const summary = checkoutSummary(demo)

  return (
    <Menu>
      <MenuTrigger
        aria-label={`Project workspace: ${summary}`}
        title="Choose checkout mode and Git base ref for this project task"
        className={clsx(triggerStyle(visual, hero), 'min-w-0 max-w-full')}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <GitBranch className="size-3.5 shrink-0 text-tertiary" strokeWidth={1.9} />
          <span className="truncate font-medium text-secondary">{summary}</span>
        </span>
        <ChevronDown className="size-3 shrink-0 opacity-55" strokeWidth={2} />
      </MenuTrigger>
      <MenuContent side="top" align="start" className="w-64">
        <MenuGroup>
          <MenuGroupLabel>Workspace mode</MenuGroupLabel>
          <MenuRadioGroup
            value={demo.checkoutMode}
            onValueChange={(v) => demo.setCheckoutMode(v)}
          >
            <MenuRadioItem value="root">
              <span className="flex flex-col">
                <span className="text-xs">Current checkout</span>
                <span className="text-[11px] text-tertiary">Edit files directly in ngertiin</span>
              </span>
            </MenuRadioItem>
            <MenuRadioItem value="worktree">
              <span className="flex flex-col">
                <span className="text-xs">New worktree</span>
                <span className="text-[11px] text-tertiary">
                  Isolated branch copy from base ref
                </span>
              </span>
            </MenuRadioItem>
            <MenuRadioItem value="existing">
              <span className="flex flex-col">
                <span className="text-xs">Existing worktree</span>
                <span className="text-[11px] text-tertiary">Continue in an active worktree</span>
              </span>
            </MenuRadioItem>
          </MenuRadioGroup>
        </MenuGroup>

        {demo.checkoutMode === 'worktree' && (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>Base reference</MenuGroupLabel>
              <MenuRadioGroup value={demo.baseRef} onValueChange={demo.setBaseRef}>
                {BASE_REFS.map((ref) => (
                  <MenuRadioItem key={ref.value} value={ref.value}>
                    <span className="font-mono text-xs">{ref.label}</span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
          </>
        )}

        {demo.checkoutMode === 'existing' && (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>Active worktrees</MenuGroupLabel>
              <MenuRadioGroup
                value={demo.existingWorktree}
                onValueChange={demo.setExistingWorktree}
              >
                {EXISTING_WORKTREES.map((wt) => (
                  <MenuRadioItem key={wt.path} value={wt.path}>
                    <span className="flex flex-col">
                      <span className="font-mono text-xs">{wt.branch}</span>
                      <span className="text-[10.5px] text-tertiary">{wt.path}</span>
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

/* ---------- Send, Steer, Queue, Stop & Voice Controls ---------- */

export function SendActionGroup({
  demo,
  hero = false,
  pillSend = false,
}: {
  demo: ComposerDemoController
  hero?: boolean
  pillSend?: boolean
}) {
  if (demo.readOnly && demo.meta.hasSlackThread) {
    return (
      <button
        type="button"
        onClick={() => demo.notify('Opened linked Slack thread')}
        className="cr-btn h-7 border border-line-control/40 px-2.5 text-[11.5px] font-medium text-primary"
      >
        <span>Open thread</span>
        <ExternalLink className="size-3" strokeWidth={1.8} />
      </button>
    )
  }

  if (demo.readOnly) return null

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Tooltip
        content={
          <span className="flex items-center gap-2">
            Voice input <Kbd combo="mod+shift+u" />
          </span>
        }
      >
        <button
          type="button"
          aria-label="Voice input"
          onClick={demo.startVoice}
          className={clsx('cr-btn cr-btn-icon', hero && 'cr-btn-hero')}
        >
          <Mic className="size-4" strokeWidth={1.85} />
        </button>
      </Tooltip>

      {demo.running ? (
        <div className="flex items-center gap-1">
          {demo.canSend && (
            <div className="flex items-center overflow-hidden rounded-lg bg-action-primary text-inverse">
              <button
                type="button"
                onClick={() => demo.submit('steer')}
                title="Send into the running turn"
                aria-label="Send into the running turn"
                className="cr-press flex h-8 items-center gap-1 pl-2.5 pr-1.5 text-xs font-medium hover:bg-white/10"
              >
                <ArrowUp className="size-3.5" strokeWidth={2.4} />
              </button>
              <Menu>
                <MenuTrigger
                  aria-label="Send options"
                  title="Send options"
                  className="flex h-8 w-6 items-center justify-center border-l border-white/15 hover:bg-white/10"
                >
                  <ChevronDown className="size-3" strokeWidth={2.2} />
                </MenuTrigger>
                <MenuContent side="top" align="end" className="w-56">
                  <MenuItem
                    icon={<ArrowUp className="size-3.5" />}
                    onClick={() => demo.submit('steer')}
                  >
                    Send into the running turn
                  </MenuItem>
                  <MenuItem
                    icon={<ListOrdered className="size-3.5" />}
                    onClick={() => demo.submit('queue')}
                  >
                    Queue after this turn
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
          )}
          <button
            type="button"
            onClick={demo.stopRun}
            title="Stop current run"
            aria-label="Stop"
            className={clsx(
              'cr-press flex size-8 items-center justify-center bg-state-selected text-primary hover:bg-error/15 hover:text-error',
              pillSend ? 'rounded-full' : 'rounded-lg',
            )}
          >
            <Square className="size-3 fill-current" strokeWidth={2.2} />
          </button>
        </div>
      ) : (
        <span className="inline-flex" title={demo.sendBlockedReason ?? 'Send'}>
          <button
            type="button"
            disabled={!demo.canSend}
            onClick={() => demo.submit('send')}
            aria-label={
              demo.sendBlockedReason ? `Send (${demo.sendBlockedReason})` : 'Send message'
            }
            className={clsx('cr-send', pillSend && 'cr-send-pill')}
          >
            <ArrowUp className="size-4" strokeWidth={2.3} />
          </button>
        </span>
      )}
    </div>
  )
}

/* ---------- Voice Dictation Overlay ---------- */

function formatElapsed(ms: number) {
  const totalSec = Math.floor(ms / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60

  return `${String(mins)}:${String(secs).padStart(2, '0')}`
}

export function VoiceDictationView({ demo }: { demo: ComposerDemoController }) {
  const recording = demo.voicePhase === 'recording'
  const slots = 40
  const padded = Array.from({ length: slots }, (_, i) => {
    const offset = demo.voiceLevels.length - slots + i

    return offset >= 0 ? demo.voiceLevels[offset] : null
  })

  return (
    <div
      className="flex flex-col gap-3 px-3.5 py-3"
      role="group"
      aria-label={recording ? 'Recording voice input' : 'Transcribing voice input'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          demo.cancelVoice()
        }
      }}
    >
      {recording ? (
        <div className="flex h-11 items-center gap-1 overflow-hidden px-1" aria-hidden>
          {padded.map((level, idx) => {
            const h = level === null ? 3 : Math.max(4, Math.round(level * 40))

            return (
              <span
                key={idx}
                data-empty={level === null || undefined}
                className="cr-wave-bar"
                style={{ height: `${String(h)}px` }}
              />
            )
          })}
        </div>
      ) : (
        <div
          className="flex h-11 items-center gap-2 px-1 text-[13px] text-secondary"
          role="status"
        >
          <Loader2 className="size-4 animate-spin text-tertiary" />
          <span>Transcribing voice note…</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs tabular-nums text-tertiary">
          {recording && <span className="size-1.5 animate-pulse rounded-full bg-error" />}
          {formatElapsed(demo.voiceElapsedMs)}
        </span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={demo.cancelVoice}
          className="cr-btn text-xs text-secondary"
        >
          Cancel <Kbd combo="Esc" />
        </button>
        <button
          type="button"
          disabled={!recording}
          onClick={() => demo.finishVoice(false)}
          className="cr-btn text-xs text-primary disabled:opacity-40"
        >
          Done <Kbd combo="mod+shift+u" />
        </button>
        <button
          type="button"
          disabled={!recording}
          onClick={() => demo.finishVoice(true)}
          aria-label="Stop and send"
          title="Stop and send"
          className="cr-send"
        >
          <ArrowUp className="size-4" strokeWidth={2.3} />
        </button>
      </div>
    </div>
  )
}

/* ---------- Attachments & Mentions ---------- */

export function AttachmentStrip({ demo }: { demo: ComposerDemoController }) {
  if (demo.attachments.length === 0) return null
  const images = demo.attachments.filter((a) => a.kind === 'image')

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {demo.attachments.map((att) => {
        if (att.kind === 'image' && att.thumbUrl) {
          const imgNum = images.findIndex((i) => i.id === att.id) + 1

          return (
            <div
              key={att.id}
              className="cr-attach-chip group relative size-11 shrink-0 overflow-visible rounded-lg"
            >
              <img
                src={att.thumbUrl}
                alt={att.name}
                className="size-full rounded-md object-cover"
              />
              <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[9.5px] font-medium tabular-nums text-white">
                #{imgNum}
              </span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() => demo.removeAttachment(att.id)}
                className="cr-press absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-surface-raised text-secondary shadow-sm ring-1 ring-line-control/40 hover:text-primary"
              >
                <X className="size-2.5" strokeWidth={2.5} />
              </button>
            </div>
          )
        }

        return (
          <div
            key={att.id}
            title={att.path}
            className="cr-attach-chip group relative flex h-10 max-w-52 items-center gap-2 rounded-lg pl-2 pr-2.5"
          >
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-state-hover text-secondary">
              {att.kind === 'folder' ? (
                <Folder className="size-3.5" strokeWidth={1.9} />
              ) : (
                <FileText className="size-3.5" strokeWidth={1.9} />
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs leading-tight text-primary">{att.name}</div>
              <div className="text-[9.5px] font-medium uppercase tracking-wide text-tertiary">
                {att.ext ?? (att.kind === 'folder' ? 'FOLDER' : 'FILE')}
              </div>
            </div>
            <button
              type="button"
              aria-label={`Remove ${att.name}`}
              onClick={() => demo.removeAttachment(att.id)}
              className="cr-press ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-tertiary hover:bg-state-selected hover:text-primary"
            >
              <X className="size-3" strokeWidth={2.2} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function MentionChipsRow({ demo }: { demo: ComposerDemoController }) {
  if (demo.mentions.length === 0) return null

  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-1">
      {demo.mentions.map((chip) => (
        <span
          key={chip.id}
          className="inline-flex items-center gap-1 rounded-md bg-state-selected px-2 py-0.5 text-xs text-primary"
        >
          <span className="text-tertiary">@</span>
          <span>{chip.label}</span>
          <button
            type="button"
            aria-label={`Remove mention ${chip.label}`}
            onClick={() => demo.removeMention(chip.id)}
            className="ml-0.5 rounded p-0.5 text-tertiary hover:text-primary"
          >
            <X className="size-2.5" strokeWidth={2.4} />
          </button>
        </span>
      ))}
    </div>
  )
}

/* ---------- Text Editor + Inline @Mention and /Slash Pickers ---------- */

function MentionIcon({ option }: { option: DemoMentionOption }) {
  if (option.kind === 'device') return <Laptop className="size-3.5 shrink-0 text-tertiary" />
  if (option.kind === 'session')
    return <AgentProviderIcon provider={option.provider} className="size-3.5 shrink-0" />

  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-state-selected text-[10px] font-semibold text-primary">
      {option.label.slice(0, 1)}
    </span>
  )
}

export function ComposerEditorArea({
  demo,
  hero = false,
  minRows = 1,
  className,
}: {
  demo: ComposerDemoController
  hero?: boolean
  minRows?: number
  className?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const hasPicker = demo.filteredMentions.length > 0 || demo.filteredSlash.length > 0

  useEffect(() => {
    const el = ref.current

    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${String(Math.min(el.scrollHeight, 180))}px`
  }, [demo.text])

  if (demo.readOnly) {
    return (
      <div className="flex min-h-9 items-center gap-2 py-1 text-[13px] text-secondary">
        <Lock className="size-3.5 shrink-0 text-tertiary" />
        <span className="min-w-0 flex-1 leading-snug">{demo.meta.readOnlyCopy}</span>
      </div>
    )
  }

  return (
    <div className={clsx('relative', className)}>
      {demo.filteredMentions.length > 0 && (
        <div
          role="listbox"
          aria-label="Mentions"
          className="cr-picker-popup absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-xl bg-main p-1"
        >
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium text-tertiary">
            People, computers &amp; bots
          </div>
          {demo.filteredMentions.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                demo.insertMention(item)
              }}
              onMouseEnter={() => demo.setPickerIndex(idx)}
              className={clsx(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                idx === demo.pickerIndex ? 'bg-state-selected text-primary' : 'text-secondary',
              )}
            >
              <MentionIcon option={item} />
              <span className="truncate text-primary">{item.label}</span>
              <span className="ml-auto truncate text-[11px] text-tertiary">{item.detail}</span>
            </button>
          ))}
        </div>
      )}

      {demo.filteredSlash.length > 0 && (
        <div
          role="listbox"
          aria-label="Slash commands"
          className="cr-picker-popup absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-xl bg-main p-1"
        >
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium text-tertiary">Commands</div>
          {demo.filteredSlash.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                demo.runSlashCommand(cmd)
              }}
              onMouseEnter={() => demo.setPickerIndex(idx)}
              className={clsx(
                'flex w-full items-baseline gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors',
                idx === demo.pickerIndex && 'bg-state-selected',
              )}
            >
              <span className="flex shrink-0 items-baseline gap-1.5">
                <span className="font-mono text-xs text-primary">{cmd.name}</span>
                {cmd.ngertiin && (
                  <span className="rounded bg-state-selected px-1 text-[10px] leading-4 text-tertiary">
                    Ngertiin
                  </span>
                )}
                {cmd.hint && <span className="text-[10.5px] text-tertiary">{cmd.hint}</span>}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-tertiary">
                {cmd.description}
              </span>
            </button>
          ))}
        </div>
      )}

      <AttachmentStrip demo={demo} />
      <MentionChipsRow demo={demo} />

      <div className="cr-editor-box">
        <textarea
          ref={ref}
          rows={hero ? Math.max(2, minRows) : minRows}
          value={demo.text}
          placeholder=""
          aria-label="Message"
          aria-placeholder={demo.meta.placeholder}
          onChange={(e) => demo.setText(e.target.value)}
          onKeyDown={(e) => {
            if (hasPicker) {
              const listLen =
                demo.filteredMentions.length > 0
                  ? demo.filteredMentions.length
                  : demo.filteredSlash.length

              if (e.key === 'ArrowDown') {
                e.preventDefault()
                demo.setPickerIndex((i) => (i + 1) % listLen)

                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                demo.setPickerIndex((i) => (i - 1 + listLen) % listLen)

                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                demo.setMentionQuery(null)
                demo.setSlashQuery(null)

                return
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                if (demo.filteredMentions[demo.pickerIndex]) {
                  demo.insertMention(demo.filteredMentions[demo.pickerIndex])
                } else if (demo.filteredSlash[demo.pickerIndex]) {
                  demo.runSlashCommand(demo.filteredSlash[demo.pickerIndex])
                }

                return
              }
            }
            if (e.key === 'Tab' && !demo.text && demo.meta.suggestion) {
              e.preventDefault()
              demo.acceptSuggestion()

              return
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              demo.submit(demo.running ? 'steer' : 'send')
            }
          }}
          className={clsx(
            'cr-textarea relative z-10 block w-full resize-none bg-transparent text-primary outline-none scrollbar-thin',
            hero
              ? 'min-h-[52px] text-[15px] leading-relaxed'
              : 'min-h-[34px] text-[14px] leading-relaxed',
          )}
        />
        {!demo.text && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-0 flex items-baseline justify-between gap-3">
            <span
              aria-hidden
              className={clsx(
                'min-w-0 truncate text-tertiary/85',
                hero ? 'text-[15px] leading-relaxed' : 'text-[14px] leading-relaxed',
              )}
            >
              {demo.meta.placeholder}
            </span>
            {!demo.running && demo.meta.suggestion && (
              <button
                type="button"
                tabIndex={-1}
                onClick={demo.acceptSuggestion}
                title="Click or press Tab to insert sample prompt"
                className="cr-cq-tab-hint pointer-events-auto shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-tertiary/75 transition-colors hover:bg-state-hover hover:text-secondary"
              >
                <span className="max-w-44 truncate">{demo.meta.suggestion}</span>
                <Kbd combo="⇥ Tab" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- Quick Inline @ / / Triggers ---------- */

export function QuickComposeTriggers({
  demo,
  hero = false,
}: {
  demo: ComposerDemoController
  hero?: boolean
}) {
  return (
    <>
      <Tooltip content="Mention a person, computer, or bot (@)">
        <button
          type="button"
          aria-label="Insert mention"
          onClick={demo.triggerMentionMenu}
          className={clsx(
            'cr-btn cr-btn-icon',
            hero && 'cr-btn-hero',
            demo.mentionQuery !== null && 'bg-state-selected text-primary',
          )}
        >
          <AtSign className="size-3.5" strokeWidth={2} />
        </button>
      </Tooltip>
      <Tooltip content="Insert slash command (/)">
        <button
          type="button"
          aria-label="Slash commands"
          onClick={demo.triggerSlashMenu}
          className={clsx(
            'cr-btn cr-btn-icon',
            hero && 'cr-btn-hero',
            demo.slashQuery !== null && 'bg-state-selected text-primary',
          )}
        >
          <Slash className="size-3.5" strokeWidth={2} />
        </button>
      </Tooltip>
    </>
  )
}

/* ---------- Overlays: Queued Strip, Replying Banner, Agent Status Banner ---------- */

const BANNER_META: Record<
  Exclude<BannerStateId, 'none'>,
  {
    Icon: typeof WifiOff
    toneText: string
    toneTint: string
    copy: string
    action?: string
  }
> = {
  offline: {
    Icon: WifiOff,
    toneText: 'text-error',
    toneTint: 'bg-error/10',
    copy: "Aria's computer (Mac mini) is offline.",
    action: 'Switch runtime',
  },
  signIn: {
    Icon: KeyRound,
    toneText: 'text-warning',
    toneTint: 'bg-warning/10',
    copy: 'OpenCode on MacBook Pro needs sign-in before taking messages.',
    action: 'Sign in',
  },
  waiting: {
    Icon: Hourglass,
    toneText: 'text-warning',
    toneTint: 'bg-warning/10',
    copy: 'Waiting for Nadia to approve access to her shared Mac mini.',
  },
  disk: {
    Icon: HardDrive,
    toneText: 'text-warning',
    toneTint: 'bg-warning/10',
    copy: 'Studio Box disk is at 94%. Clear build caches to avoid interrupted runs.',
    action: 'Clear caches',
  },
  paused: {
    Icon: Pause,
    toneText: 'text-tertiary',
    toneTint: 'bg-state-hover',
    copy: 'Studio Box is paused and will wake automatically when you send.',
  },
}

export function ComposerTopOverlays({
  demo,
  flush = false,
}: {
  demo: ComposerDemoController
  flush?: boolean
}) {
  const bannerInfo = demo.banner !== 'none' ? BANNER_META[demo.banner] : null

  return (
    <div className={clsx('flex flex-col gap-1.5', flush ? 'mb-1.5' : 'mb-2')}>
      {demo.replying && !demo.readOnly && (
        <div className="cr-overlay-strip flex items-start gap-2 rounded-xl px-3 py-2 text-xs">
          <CornerUpLeft className="mt-0.5 size-3.5 shrink-0 text-tertiary" strokeWidth={2} />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-secondary">Replying to {demo.replying.author}</div>
            <div className="line-clamp-1 text-tertiary">{demo.replying.text}</div>
          </div>
          <button
            type="button"
            aria-label="Cancel reply"
            onClick={() => demo.setReplying(null)}
            className="cr-press flex size-5 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-primary"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {bannerInfo && !demo.readOnly && (
        <div
          role="status"
          className={clsx(
            'flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs text-secondary',
            bannerInfo.toneTint,
          )}
        >
          <bannerInfo.Icon className={clsx('size-3.5 shrink-0', bannerInfo.toneText)} />
          <span className="min-w-0 flex-1 leading-snug">{bannerInfo.copy}</span>
          {bannerInfo.action && (
            <button
              type="button"
              onClick={() => {
                const label = bannerInfo.action ?? 'Action'

                demo.setBanner('none')
                demo.notify(`${label} completed`)
              }}
              className="cr-press shrink-0 rounded-md px-2 py-0.5 text-[11.5px] font-medium text-primary hover:bg-state-hover"
            >
              {bannerInfo.action}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => demo.setBanner('none')}
            className="cr-press flex size-5 shrink-0 items-center justify-center rounded text-tertiary hover:text-primary"
          >
            <X className="size-3" />
          </button>
        </div>
      )}

      {demo.queued.length > 0 && !demo.readOnly && (
        <div className="cr-overlay-strip rounded-xl px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-medium text-tertiary">
            <ListPlus className="size-3" />
            <span>Up next · {demo.queued.length}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            {demo.queued.map((item, idx) => (
              <div
                key={item.id}
                className="group flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-state-hover"
              >
                <span className="w-3 shrink-0 text-[10.5px] tabular-nums text-tertiary">
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-secondary">{item.text}</span>
                {item.files.length > 0 && (
                  <span className="shrink-0 text-[10.5px] text-tertiary">
                    {item.files.length} file
                  </span>
                )}
                <button
                  type="button"
                  title="Send into running turn"
                  aria-label="Send into running turn"
                  onClick={() => demo.steerQueuedItem(item.id)}
                  className="cr-press flex size-6 items-center justify-center rounded text-tertiary hover:bg-state-selected hover:text-primary"
                >
                  <CornerDownRight className="size-3" />
                </button>
                <button
                  type="button"
                  title="Take back"
                  aria-label="Take back"
                  onClick={() => demo.removeQueuedItem(item.id)}
                  className="cr-press flex size-6 items-center justify-center rounded text-tertiary hover:bg-state-selected hover:text-primary"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function FeedbackLine({ message }: { message: string | null }) {
  if (!message) return null

  return (
    <div className="mt-2 flex items-center gap-1.5 px-1 text-[11.5px] text-tertiary">
      <Check className="size-3 text-success" strokeWidth={2.4} />
      <span>{message}</span>
    </div>
  )
}

/* ---------- Faithful Baseline: Current Production Composer (.bc-shell / .bc-card) ---------- */

export function ActualComposerBaseline({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero

  return (
    <div className="w-full">
      {demo.meta.showProjectCheckout && !demo.readOnly && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-secondary">
          <span>Workspace</span>
          <select
            aria-label="Workspace mode"
            value={demo.checkoutMode}
            onChange={(e) => demo.setCheckoutMode(e.target.value as CheckoutMode)}
            className="rounded-md border border-line-control bg-surface px-2 py-1 text-xs"
          >
            <option value="root">Current checkout</option>
            <option value="worktree">New worktree</option>
            <option value="existing">Existing worktree</option>
          </select>
          {demo.checkoutMode === 'worktree' && (
            <select
              aria-label="Base reference"
              value={demo.baseRef}
              onChange={(e) => demo.setBaseRef(e.target.value)}
              className="rounded-md border border-line-control bg-surface px-2 py-1 text-xs"
            >
              {BASE_REFS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <ComposerTopOverlays demo={demo} />

      <div className="bc-container relative w-full">
        <div className="bc-shell">
          <div
            className={clsx(
              'bc-card relative composer-surface bg-composer',
              hero ? 'px-5 pb-3 pt-4' : 'px-3 pb-2 pt-2.5',
            )}
          >
            {demo.voicePhase !== 'idle' ? (
              <VoiceDictationView demo={demo} />
            ) : (
              <>
                <ComposerEditorArea demo={demo} hero={hero} />
                <div className="mt-1 flex items-center gap-1">
                  {!demo.readOnly && (
                    <>
                      <AttachMenuControl demo={demo} hero={hero} />
                      {demo.meta.showAuthMode && <AuthModeControl demo={demo} hero={hero} />}
                    </>
                  )}
                  <div className="flex-1" />
                  {!demo.readOnly && demo.meta.showModel && (
                    <ModelEffortControl demo={demo} hero={hero} />
                  )}
                  <SendActionGroup demo={demo} hero={hero} />
                </div>
              </>
            )}
          </div>

          {!demo.readOnly &&
            (demo.meta.showRuntime || demo.meta.showCredentials || demo.meta.showComputers) && (
              <div className="chat-composer-setup flex min-w-0 flex-wrap items-center gap-1 px-2 pb-1.5">
                {demo.meta.showRuntime && <RuntimeDeviceControl demo={demo} hero={hero} />}
                <div className="flex-1" />
                {demo.meta.showBotToolsAction && (
                  <button
                    type="button"
                    onClick={() => demo.notify('Opened Bot access panel')}
                    className="chat-setup-action"
                  >
                    Tools
                  </button>
                )}
                {demo.meta.showCredentials && <CredentialsControl demo={demo} hero={hero} />}
                {demo.meta.showComputers && <ComputersAccessControl demo={demo} hero={hero} />}
              </div>
            )}
        </div>
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ---------- Helper row for Variant E rail ---------- */

export function RailSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="px-2 text-[10px] font-medium text-tertiary">{label}</span>
      {children}
    </div>
  )
}
