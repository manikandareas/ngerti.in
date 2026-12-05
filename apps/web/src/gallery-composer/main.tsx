/* eslint-disable react-refresh/only-export-components, max-lines, max-lines-per-function -- standalone composer redesign gallery */
import clsx from 'clsx'
import {
  Bot,
  Columns2,
  FolderGit2,
  ListTodo,
  MessagesSquare,
  Moon,
  PanelRight,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../workspace-client'
import '../index.css'
import '../styles/transitions-root.css'
import '../styles/transitions.css'
import '../styles/bot-bubble.css'
import '../styles/bot-composer.css'
import '../styles/task-turn.css'
import '../styles/chat-redesign.css'
import './composer-redesign.css'

import { AgentAvatar } from '../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../components/agent/panel/icons'
import { ToastProvider } from '../components/ui/ToastProvider'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { useTheme } from '../hooks/useTheme'

import { ActualComposerBaseline } from './controls'
import { CONTEXT_META, PROJECT_STARTERS } from './types'
import { useComposerDemo } from './useComposerDemo'
import { COMPOSER_VARIANTS } from './variants'

import type { BannerStateId, ComposerContextId, ComposerPresetId } from './types'
import type { ComposerVariantSpec } from './variants'
import type { ReactNode } from 'react'

const CONTEXTS: { id: ComposerContextId; label: string; Icon: typeof ListTodo }[] = [
  { id: 'task', label: 'Task', Icon: ListTodo },
  { id: 'bot', label: 'Bot Chat', Icon: Bot },
  { id: 'group', label: 'Group Chat', Icon: MessagesSquare },
  { id: 'project', label: 'Project', Icon: FolderGit2 },
]

const PRESETS: { id: ComposerPresetId; label: string }[] = [
  { id: 'ready', label: 'Ready' },
  { id: 'draft', label: 'Draft & Files' },
  { id: 'running', label: 'Running + Queue' },
  { id: 'banner', label: 'Status Banner' },
  { id: 'readonly', label: 'Read-Only' },
]

const BANNERS: { id: Exclude<BannerStateId, 'none'>; label: string }[] = [
  { id: 'signIn', label: 'Sign-in needed' },
  { id: 'offline', label: 'Computer offline' },
  { id: 'waiting', label: 'Share approval' },
  { id: 'disk', label: 'Low disk' },
  { id: 'paused', label: 'Paused box' },
]

/* ---------- Realistic Ngertiin page backdrop above each composer ---------- */

function SheetContextPreview({
  context,
  onPickStarter,
}: {
  context: ComposerContextId
  onPickStarter?: (text: string) => void
}) {
  if (context === 'bot') {
    return (
      <div className="mb-4 flex flex-col gap-2.5 text-[13px]">
        <div className="cr-divider-b flex items-center gap-2 pb-2.5">
          <AgentAvatar
            agentId="bot-aria"
            avatar="aria"
            avatarBackground="peach"
            provider="codex"
            size={24}
          />
          <span className="font-medium text-primary">Aria</span>
          <span className="text-[11.5px] text-tertiary">· Online on MacBook Pro</span>
        </div>
        <div className="flex justify-end">
          <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-state-selected px-3.5 py-2 text-[13px] leading-relaxed text-primary">
            Can you review the composer border contrast in both dark and light mode?
          </div>
        </div>
        <div className="flex items-end gap-2">
          <AgentAvatar
            agentId="bot-aria"
            avatar="aria"
            avatarBackground="peach"
            provider="codex"
            size={24}
          />
          <div className="max-w-[84%] rounded-2xl rounded-bl-sm bg-state-hover px-3.5 py-2 text-[13px] leading-relaxed text-secondary">
            Checked both themes—the solid line-control border creates a sharp double outline around
            the tucked bar. Ready to test softer surface steps.
          </div>
        </div>
      </div>
    )
  }

  if (context === 'group') {
    return (
      <div className="mb-4 flex flex-col gap-2.5 text-[13px]">
        <div className="cr-divider-b flex items-center gap-2 pb-2.5">
          <span className="flex size-6 items-center justify-center rounded-md bg-state-selected text-[11px] font-semibold text-primary">
            #
          </span>
          <span className="font-medium text-primary">Release Ops</span>
          <span className="text-[11.5px] text-tertiary">
            · 3 members · @mention to route reply
          </span>
        </div>
        <div className="flex items-start gap-2">
          <AgentAvatar
            agentId="bot-citra"
            avatar="citra"
            avatarBackground="sky"
            provider="claude-code"
            size={24}
          />
          <div className="max-w-[84%] rounded-2xl rounded-bl-sm bg-state-hover px-3.5 py-2 text-[13px] leading-relaxed text-secondary">
            <span className="mb-0.5 block text-[11px] font-medium text-primary">Citra Review</span>
            Staging deploy finished green. Mention <span className="text-primary">@Aria</span> if
            you want the changelog published now.
          </div>
        </div>
      </div>
    )
  }

  if (context === 'project') {
    return (
      <div className="mb-5 flex flex-col items-center pt-1 text-center">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-tertiary">
          <FolderGit2 className="size-3.5" />
          <span>ngertiin</span>
        </div>
        <h3 className="text-lg font-semibold tracking-tight text-primary">New task in ngertiin</h3>
        {onPickStarter && (
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
            {PROJECT_STARTERS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => onPickStarter(starter)}
                className="cr-pill text-[11.5px]"
              >
                {starter}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mb-4 flex flex-col gap-2 text-[13px]">
      <div className="cr-divider-b flex items-center gap-2 pb-2.5">
        <AgentProviderIcon provider="claude-code" className="size-3.5 shrink-0" />
        <span className="font-medium text-primary">Release readiness review</span>
        <span className="text-[11.5px] text-tertiary">· Workspace: ngertiin</span>
      </div>
      <div className="px-0.5 text-[13px] leading-relaxed text-secondary">
        Verified dark and light surface tokens in{' '}
        <code className="rounded bg-state-hover px-1 py-0.5 font-mono text-[11.5px] text-primary">
          packages/design-tokens
        </code>
        . Stepping the composer fill within 4% of the sheet keeps controls legible without heavy
        framing.
      </div>
    </div>
  )
}

/* ---------- Individual Interactive Variant Card ---------- */

function VariantShowcase({
  spec,
  context,
  preset,
  bannerOverride,
  narrow,
  showBackdrop,
}: {
  spec: ComposerVariantSpec
  context: ComposerContextId
  preset: ComposerPresetId
  bannerOverride: BannerStateId
  narrow: boolean
  showBackdrop: boolean
}) {
  const demo = useComposerDemo({ context, preset, bannerOverride })
  const VariantView = spec.Component

  return (
    <section className="flex min-w-0 flex-col">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-0.5">
        <h2 className="text-[14.5px] font-semibold tracking-tight text-primary">
          <span className="font-mono text-xs font-medium text-tertiary">{spec.id}</span>
          <span className="mx-1.5 text-tertiary">·</span>
          {spec.name}
        </h2>
        <div className="flex items-center gap-1.5 text-[11px] text-tertiary">
          <span>{spec.surfaceSummary}</span>
          <span aria-hidden>·</span>
          <span>{spec.borderSummary}</span>
        </div>
      </div>

      <p className="mb-3 px-0.5 text-xs leading-relaxed text-secondary">{spec.note}</p>

      <div className="cr-sheet-stage">
        <div className="cr-stage-inner" data-narrow={narrow || undefined}>
          {showBackdrop && (
            <SheetContextPreview
              context={context}
              onPickStarter={context === 'project' ? (starter) => demo.setText(starter) : undefined}
            />
          )}
          <VariantView demo={demo} />
        </div>
      </div>
    </section>
  )
}

function BaselineShowcase({
  context,
  preset,
  bannerOverride,
  narrow,
  showBackdrop,
}: {
  context: ComposerContextId
  preset: ComposerPresetId
  bannerOverride: BannerStateId
  narrow: boolean
  showBackdrop: boolean
}) {
  const demo = useComposerDemo({ context, preset, bannerOverride })

  return (
    <section className="flex min-w-0 flex-col">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-0.5">
        <h2 className="text-[14.5px] font-semibold tracking-tight text-primary">
          Current production composer
        </h2>
        <div className="flex items-center gap-1.5 text-[11px] text-tertiary">
          <span>#282828 over #131313</span>
          <span aria-hidden>·</span>
          <span>Double solid border</span>
        </div>
      </div>

      <p className="mb-3 px-0.5 text-xs leading-relaxed text-secondary">
        Baseline saat ini: kartu raised dengan border solid{' '}
        <code className="rounded bg-state-hover px-1 py-0.5 font-mono text-[11px]">
          --color-line-control
        </code>{' '}
        (#383838 / #D0D0D0) yang bertumpuk -18px di atas tray kontras, plus native select di mode
        Project.
      </p>

      <div className="cr-sheet-stage">
        <div className="cr-stage-inner" data-narrow={narrow || undefined}>
          {showBackdrop && (
            <SheetContextPreview
              context={context}
              onPickStarter={context === 'project' ? (starter) => demo.setText(starter) : undefined}
            />
          )}
          <ActualComposerBaseline demo={demo} />
        </div>
      </div>
    </section>
  )
}

/* ---------- Gallery Shell ---------- */

function SegmentedButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        'cr-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
        active
          ? 'bg-state-selected font-medium text-primary'
          : 'text-secondary hover:bg-state-hover hover:text-primary',
      )}
    >
      {children}
    </button>
  )
}

function readHashVariant(): ComposerVariantSpec['id'] | null {
  const raw = location.hash.slice(1).toUpperCase()
  const match = COMPOSER_VARIANTS.find((v) => v.id === raw)

  return match ? match.id : null
}

function ComposerGalleryApp() {
  const { resolved: theme, setPreference } = useTheme()
  const [focusId, setFocusId] = useState<ComposerVariantSpec['id'] | null>(readHashVariant)
  const [context, setContext] = useState<ComposerContextId>('task')
  const [preset, setPreset] = useState<ComposerPresetId>('ready')
  const [bannerKind, setBannerKind] = useState<Exclude<BannerStateId, 'none'>>('signIn')
  const [compareBaseline, setCompareBaseline] = useState(false)
  const [narrow, setNarrow] = useState(false)
  const [showBackdrop, setShowBackdrop] = useState(true)
  const [resetSeed, setResetSeed] = useState(0)

  useEffect(() => {
    const onHash = () => setFocusId(readHashVariant())

    window.addEventListener('hashchange', onHash)

    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const selectFocus = (next: ComposerVariantSpec['id'] | null) => {
    setFocusId(next)
    if (next) setCompareBaseline(true)
    history.replaceState(null, '', next ? `#${next}` : location.pathname + location.search)
  }

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'

    setPreference(next)
    document.documentElement.classList.toggle('light', next === 'light')
  }

  const visibleVariants = focusId
    ? COMPOSER_VARIANTS.filter((v) => v.id === focusId)
    : COMPOSER_VARIANTS

  return (
    <div className="cr-page cr-scroll h-screen overflow-y-auto bg-surface-canvas text-primary">
      <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-6">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-[21px] font-semibold tracking-tight text-primary">
              Composer redesign gallery
            </h1>
            <p className="mt-1 text-[13px] leading-relaxed text-secondary">
              Enam variasi layout komposer input Ngertiin dengan warna permukaan &amp; border yang
              lebih lembut mengikuti token aplikasi. Semua kontrol aktif—device/runtime, model &amp;
              effort slider, auth mode, credentials, project worktree, @mention, /slash, attachment,
              dan voice dictation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedButton
              active={compareBaseline}
              onClick={() => setCompareBaseline((v) => !v)}
            >
              <Columns2 className="size-3.5" />
              <span>Compare current</span>
            </SegmentedButton>
            <SegmentedButton active={narrow} onClick={() => setNarrow((v) => !v)}>
              <PanelRight className="size-3.5" />
              <span>{narrow ? 'Sidebar 380px' : 'Full width'}</span>
            </SegmentedButton>
            <SegmentedButton active={showBackdrop} onClick={() => setShowBackdrop((v) => !v)}>
              <span>Chat context</span>
            </SegmentedButton>
            <button
              type="button"
              onClick={toggleTheme}
              className="cr-press inline-flex h-7 items-center gap-1.5 rounded-lg bg-state-hover px-2.5 text-xs font-medium text-primary hover:bg-state-selected"
            >
              {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => setResetSeed((n) => n + 1)}
              title="Reset all composer drafts and toggles"
              className="cr-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs text-secondary hover:bg-state-hover hover:text-primary"
            >
              <RotateCcw className="size-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </header>

        {/* Sticky workbench controls */}
        <div className="cr-sticky-bar -mx-6 mt-5 px-6 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Variant selector */}
            <nav aria-label="Composer variants" className="cr-toolbar-group">
              <SegmentedButton active={focusId === null} onClick={() => selectFocus(null)}>
                All ({COMPOSER_VARIANTS.length})
              </SegmentedButton>
              {COMPOSER_VARIANTS.map((v) => (
                <SegmentedButton
                  key={v.id}
                  active={focusId === v.id}
                  onClick={() => selectFocus(v.id)}
                >
                  <span className="font-mono text-[11px] opacity-65">{v.id}</span>
                  <span>{v.name}</span>
                </SegmentedButton>
              ))}
            </nav>

            {/* Context switcher */}
            <div className="cr-toolbar-group" role="group" aria-label="Page context">
              {CONTEXTS.map(({ id, label, Icon }) => (
                <SegmentedButton key={id} active={context === id} onClick={() => setContext(id)}>
                  <Icon className="size-3.5 opacity-80" />
                  <span>{label}</span>
                </SegmentedButton>
              ))}
            </div>

            {/* State presets */}
            <div className="cr-toolbar-group" role="group" aria-label="Composer state">
              {PRESETS.map((p) => (
                <SegmentedButton key={p.id} active={preset === p.id} onClick={() => setPreset(p.id)}>
                  {p.label}
                </SegmentedButton>
              ))}
            </div>
          </div>

          {preset === 'banner' && (
            <div className="cr-divider-t mt-2 flex flex-wrap items-center gap-1 pt-2">
              <span className="mr-1 text-[11px] font-medium text-tertiary">Banner kind:</span>
              {BANNERS.map((b) => (
                <SegmentedButton
                  key={b.id}
                  active={bannerKind === b.id}
                  onClick={() => setBannerKind(b.id)}
                >
                  {b.label}
                </SegmentedButton>
              ))}
            </div>
          )}
        </div>

        {/* Active context hint */}
        <div className="mt-4 text-xs text-tertiary">
          Showing <span className="font-medium text-secondary">{CONTEXT_META[context].label}</span>{' '}
          composer · Ketik <code className="font-mono text-secondary">@</code> untuk mention,{' '}
          <code className="font-mono text-secondary">/</code> untuk slash command,{' '}
          <code className="font-mono text-secondary">Tab</code> untuk prompt suggestion, atau klik
          ikon mikrofon untuk simulasi voice dictation.
        </div>

        {/* Variants + optional Baseline Grid */}
        <div
          className={clsx(
            'cr-variants-grid mt-6',
            focusId && !compareBaseline && 'cr-focus-single',
          )}
          data-columns={!focusId || compareBaseline ? '2' : '1'}
        >
          {compareBaseline && (
            <BaselineShowcase
              key={`baseline-${context}-${preset}-${bannerKind}-${String(resetSeed)}`}
              context={context}
              preset={preset}
              bannerOverride={bannerKind}
              narrow={narrow}
              showBackdrop={showBackdrop}
            />
          )}

          {visibleVariants.map((spec) => (
            <VariantShowcase
              key={`${spec.id}-${context}-${preset}-${bannerKind}-${String(resetSeed)}`}
              spec={spec}
              context={context}
              preset={preset}
              bannerOverride={bannerKind}
              narrow={narrow}
              showBackdrop={showBackdrop}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

const rootEl = document.getElementById('root')

if (rootEl) {
  const root = createRoot(rootEl)

  import.meta.hot?.dispose(() => root.unmount())
  root.render(
    <StrictMode>
      <ThemeProvider>
        <ToastProvider>
          <ComposerGalleryApp />
        </ToastProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}
