/* eslint-disable react-refresh/only-export-components, max-lines, complexity -- six composer layout variants for the gallery */
import clsx from 'clsx'

import {
  AttachMenuControl,
  AuthModeControl,
  ComposerEditorArea,
  ComposerTopOverlays,
  ComputersAccessControl,
  CredentialsControl,
  FeedbackLine,
  ModelEffortControl,
  ProjectCheckoutPicker,
  QuickComposeTriggers,
  RailSection,
  RuntimeDeviceControl,
  SendActionGroup,
  VoiceDictationView,
} from './controls'

import type { ComposerDemoController } from './useComposerDemo'
import type { ComponentType } from 'react'

export type ComposerVariantSpec = {
  id: 'A' | 'B' | 'C' | 'D' | 'E' | 'F'
  name: string
  tagline: string
  note: string
  surfaceSummary: string
  borderSummary: string
  Component: ComponentType<{ demo: ComposerDemoController }>
}

const HERO_PAD = 'px-4 pb-2.5 pt-3.5'
const COMPACT_PAD = 'px-3.5 pb-2 pt-2.5'

/* ==========================================================================
 * Variant A — Soft Unified
 * One continuous calm surface, whisper hairline, zero nested tray or overlap.
 * ========================================================================== */
function VariantSoftUnified({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />
      <div className={clsx('cr-var-a relative', hero ? HERO_PAD : COMPACT_PAD)}>
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <>
            {!demo.readOnly && demo.meta.showProjectCheckout && (
              <div className="cr-divider-b mb-2 flex flex-wrap items-center gap-1.5 pb-2">
                <span className="text-[11px] font-medium text-tertiary">Workspace</span>
                <ProjectCheckoutPicker demo={demo} visual="pill" />
              </div>
            )}

            <ComposerEditorArea demo={demo} hero={hero} />

            <div className="mt-2 flex items-center gap-1">
              {!demo.readOnly && (
                <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
                  <AttachMenuControl demo={demo} hero={hero} />
                  {demo.meta.showRuntime && (
                    <RuntimeDeviceControl demo={demo} hero={hero} compactLabel />
                  )}
                  {demo.meta.showAuthMode && (
                    <AuthModeControl demo={demo} hero={hero} compact short />
                  )}
                </div>
              )}
              {!demo.readOnly && (
                <div className="flex shrink-0 items-center gap-0.5">
                  {demo.meta.showCredentials && <CredentialsControl demo={demo} hero={hero} />}
                  {demo.meta.showComputers && <ComputersAccessControl demo={demo} hero={hero} />}
                  {demo.meta.showModel && <ModelEffortControl demo={demo} hero={hero} />}
                </div>
              )}
              <SendActionGroup demo={demo} hero={hero} />
            </div>
          </>
        )}
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ==========================================================================
 * Variant B — Recessed Well
 * Borderless tonal input well (mirrors Ngertiin's tonal sidebar cards) with
 * quiet bare environment controls floating above it on the sheet.
 * ========================================================================== */
function VariantRecessedWell({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero
  const hasTopBar =
    !demo.readOnly &&
    (demo.meta.showRuntime ||
      demo.meta.showProjectCheckout ||
      demo.meta.showCredentials ||
      demo.meta.showComputers)

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />

      {hasTopBar && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1 px-0.5">
          {demo.meta.showRuntime && <RuntimeDeviceControl demo={demo} />}
          {demo.meta.showProjectCheckout && <ProjectCheckoutPicker demo={demo} />}
          <div className="min-w-2 flex-1" />
          {demo.meta.showCredentials && (
            <CredentialsControl demo={demo} showLogos={demo.context === 'bot'} />
          )}
          {demo.meta.showComputers && <ComputersAccessControl demo={demo} />}
        </div>
      )}

      <div className={clsx('cr-var-b-well relative', hero ? HERO_PAD : COMPACT_PAD)}>
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <>
            <ComposerEditorArea demo={demo} hero={hero} />
            <div className="mt-1.5 flex items-center gap-1">
              {!demo.readOnly && (
                <>
                  <AttachMenuControl demo={demo} hero={hero} />
                  <QuickComposeTriggers demo={demo} hero={hero} />
                  {demo.meta.showAuthMode && <AuthModeControl demo={demo} hero={hero} />}
                </>
              )}
              <div className="flex-1" />
              {!demo.readOnly && demo.meta.showModel && (
                <ModelEffortControl demo={demo} hero={hero} />
              )}
              <SendActionGroup demo={demo} hero={hero} pillSend />
            </div>
          </>
        )}
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ==========================================================================
 * Variant C — Split Dock
 * Direct refinement of Ngertiin's 2-zone hierarchy without the overlapping
 * -18px double-border tuck or dark contrast cliff. One shell, flush shelf.
 * ========================================================================== */
function VariantSplitDock({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero
  const hasShelf =
    !demo.readOnly &&
    (demo.meta.showRuntime ||
      demo.meta.showProjectCheckout ||
      demo.meta.showCredentials ||
      demo.meta.showComputers)

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />
      <div className="cr-var-c relative">
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <>
            <div className={hero ? HERO_PAD : COMPACT_PAD}>
              <ComposerEditorArea demo={demo} hero={hero} />
              <div className="mt-1.5 flex items-center gap-1">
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
            </div>

            {hasShelf && (
              <div className="cr-var-c-shelf flex flex-wrap items-center gap-1 px-2.5 py-1.5">
                {demo.meta.showRuntime && <RuntimeDeviceControl demo={demo} />}
                {demo.meta.showProjectCheckout && (
                  <>
                    <span className="cr-vsep" aria-hidden />
                    <ProjectCheckoutPicker demo={demo} />
                  </>
                )}
                <div className="min-w-2 flex-1" />
                {demo.meta.showCredentials && (
                  <CredentialsControl
                    demo={demo}
                    showLabel={demo.context === 'bot'}
                    showLogos={demo.context === 'bot'}
                  />
                )}
                {demo.meta.showComputers && <ComputersAccessControl demo={demo} />}
              </div>
            )}
          </>
        )}
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ==========================================================================
 * Variant D — Top Ribbon
 * Environment & access ribbon anchored cleanly along the top edge so computer,
 * workspace checkout, and tool scope are confirmed before composing.
 * ========================================================================== */
function VariantTopRibbon({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero
  const hasRibbon =
    !demo.readOnly &&
    (demo.meta.showRuntime ||
      demo.meta.showProjectCheckout ||
      demo.meta.showCredentials ||
      demo.meta.showComputers)

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />
      <div className="cr-var-d relative">
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <>
            {hasRibbon && (
              <div className="cr-var-d-ribbon flex flex-wrap items-center gap-1 px-2.5 py-1.5">
                {demo.meta.showRuntime && <RuntimeDeviceControl demo={demo} />}
                {demo.meta.showProjectCheckout && (
                  <>
                    <span className="cr-vsep" aria-hidden />
                    <ProjectCheckoutPicker demo={demo} />
                  </>
                )}
                <div className="min-w-2 flex-1" />
                {demo.meta.showCredentials && (
                  <CredentialsControl demo={demo} showLogos={demo.context === 'bot'} />
                )}
                {demo.meta.showComputers && <ComputersAccessControl demo={demo} />}
              </div>
            )}

            <div className={hero ? HERO_PAD : COMPACT_PAD}>
              <ComposerEditorArea demo={demo} hero={hero} />
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {!demo.readOnly && (
                  <>
                    <AttachMenuControl demo={demo} visual="pill" />
                    <QuickComposeTriggers demo={demo} />
                    {demo.meta.showAuthMode && <AuthModeControl demo={demo} visual="pill" />}
                  </>
                )}
                <div className="flex-1" />
                {!demo.readOnly && demo.meta.showModel && (
                  <ModelEffortControl demo={demo} visual="pill" />
                )}
                <SendActionGroup demo={demo} hero={hero} />
              </div>
            </div>
          </>
        )}
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ==========================================================================
 * Variant E — Side Cockpit
 * Two-column split on desktop: uncluttered writing lane on the left, softly
 * tinted docked control rail on the right. Collapses cleanly on narrow panes.
 * ========================================================================== */
function VariantSideCockpit({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero
  const hasRail =
    !demo.readOnly &&
    (demo.meta.showRuntime ||
      demo.meta.showModel ||
      demo.meta.showAuthMode ||
      demo.meta.showCredentials ||
      demo.meta.showComputers ||
      demo.meta.showProjectCheckout)

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />
      <div className="cr-var-e relative">
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <div className={clsx(hasRail && 'cr-var-e-grid')}>
            <div
              className={clsx(
                'flex min-w-0 flex-col justify-between',
                hero ? HERO_PAD : COMPACT_PAD,
              )}
            >
              <ComposerEditorArea demo={demo} hero={hero} minRows={hasRail ? 3 : 2} />
              <div className="mt-2.5 flex items-center gap-1">
                {!demo.readOnly && (
                  <>
                    <AttachMenuControl demo={demo} hero={hero} />
                    <QuickComposeTriggers demo={demo} hero={hero} />
                  </>
                )}
                <div className="flex-1" />
                <SendActionGroup demo={demo} hero={hero} />
              </div>
            </div>

            {hasRail && (
              <div className="cr-var-e-rail flex flex-col justify-center gap-2 p-2.5">
                {demo.meta.showRuntime && (
                  <RailSection label="Runtime">
                    <RuntimeDeviceControl demo={demo} visual="rail" align="end" />
                  </RailSection>
                )}
                {demo.meta.showModel && (
                  <RailSection label="Model">
                    <ModelEffortControl demo={demo} visual="rail" align="end" />
                  </RailSection>
                )}
                {demo.meta.showProjectCheckout && (
                  <RailSection label="Workspace">
                    <ProjectCheckoutPicker demo={demo} visual="rail" />
                  </RailSection>
                )}
                {(demo.meta.showAuthMode || demo.meta.showCredentials || demo.meta.showComputers) && (
                  <div className="cr-divider-t flex flex-col gap-1.5 pt-2">
                    {demo.meta.showAuthMode && <AuthModeControl demo={demo} visual="rail" />}
                    {(demo.meta.showCredentials || demo.meta.showComputers) && (
                      <div className="flex items-center gap-1 px-0.5">
                        {demo.meta.showCredentials && (
                          <CredentialsControl demo={demo} visual="pill" showLabel />
                        )}
                        {demo.meta.showComputers && (
                          <ComputersAccessControl demo={demo} visual="pill" />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

/* ==========================================================================
 * Variant F — Airy Capsule
 * Minimal floating input capsule dedicated to writing & sending; all runtime,
 * model, workspace, and access controls sit outside as quiet floating pills.
 * ========================================================================== */
function VariantAiryCapsule({ demo }: { demo: ComposerDemoController }) {
  const hero = demo.meta.hero
  const hasFooterPills =
    !demo.readOnly &&
    (demo.meta.showRuntime ||
      demo.meta.showModel ||
      demo.meta.showAuthMode ||
      demo.meta.showProjectCheckout ||
      demo.meta.showCredentials ||
      demo.meta.showComputers)

  return (
    <div className="w-full">
      <ComposerTopOverlays demo={demo} />

      <div className={clsx('cr-var-f-capsule relative', hero ? HERO_PAD : COMPACT_PAD)}>
        {demo.voicePhase !== 'idle' ? (
          <VoiceDictationView demo={demo} />
        ) : (
          <>
            <ComposerEditorArea demo={demo} hero={hero} />
            <div className="mt-1.5 flex items-center gap-1">
              {!demo.readOnly && (
                <>
                  <AttachMenuControl demo={demo} hero={hero} />
                  <QuickComposeTriggers demo={demo} hero={hero} />
                </>
              )}
              <div className="flex-1" />
              <SendActionGroup demo={demo} hero={hero} pillSend />
            </div>
          </>
        )}
      </div>

      {hasFooterPills && (
        <div className="mt-2 flex flex-wrap items-center gap-1 px-0.5">
          {demo.meta.showRuntime && (
            <RuntimeDeviceControl demo={demo} visual="pill" compactLabel />
          )}
          {demo.meta.showModel && <ModelEffortControl demo={demo} visual="pill" align="start" />}
          {demo.meta.showAuthMode && <AuthModeControl demo={demo} visual="pill" short />}
          {demo.meta.showProjectCheckout && <ProjectCheckoutPicker demo={demo} visual="pill" />}
          <div className="min-w-1 flex-1" />
          {demo.meta.showCredentials && (
            <CredentialsControl demo={demo} visual="pill" showLogos={demo.context === 'bot'} />
          )}
          {demo.meta.showComputers && <ComputersAccessControl demo={demo} visual="pill" />}
        </div>
      )}
      <FeedbackLine message={demo.feedback} />
    </div>
  )
}

export const COMPOSER_VARIANTS: ComposerVariantSpec[] = [
  {
    id: 'A',
    name: 'Soft Unified',
    tagline: 'Single continuous card, whisper hairline, balanced single toolbar',
    note: 'Menghapus tray ganda bertumpuk. Semua kontrol (attach, device/runtime, auth mode, credentials, computers, model, voice, send) berada dalam satu permukaan lembut yang selaras dengan warna sheet.',
    surfaceSummary: 'Sheet + 3.6% tint',
    borderSummary: '6.8% alpha hairline',
    Component: VariantSoftUnified,
  },
  {
    id: 'B',
    name: 'Recessed Well',
    tagline: 'Borderless tonal input well + bare environment bar above',
    note: 'Tanpa border keras saat diam—mengikuti gaya kartu tonal di sidebar Ngertiin. Info device, workspace, dan akses mengambang ringan di atas input, sehingga area mengetik terasa sangat lapang.',
    surfaceSummary: 'Tonal recessed well',
    borderSummary: 'Borderless at rest',
    Component: VariantRecessedWell,
  },
  {
    id: 'C',
    name: 'Split Dock',
    tagline: 'Borderless two-tier tonal shell with flush shelf and no double border',
    note: 'Mempertahankan pemisahan 2 baris seperti komposer sekarang (aksi pesan di atas, environment & akses di bawah), dengan border luar transparan saat diam seperti varian B dan shelf tonal rata di bawah.',
    surfaceSummary: 'Tonal well / flush shelf',
    borderSummary: 'Borderless at rest + 5.5% divider',
    Component: VariantSplitDock,
  },
  {
    id: 'D',
    name: 'Top Ribbon',
    tagline: 'Structured environment header ribbon above the compose field',
    note: 'Memindahkan pemilihan computer, project checkout, dan akses tools ke pita atas terintegrasi. Pengguna melihat target eksekusi terlebih dahulu sebelum mengetik, dengan aksi pill di bawah.',
    surfaceSummary: '1.6% ribbon + 3.6% body',
    borderSummary: 'Single outer + 5.5% divider',
    Component: VariantTopRibbon,
  },
  {
    id: 'E',
    name: 'Side Cockpit',
    tagline: 'Two-column desktop layout: writing lane left, docked rail right',
    note: 'Memecah kepadatan toolbar bawah menjadi dua kolom di layar lebar: area tulis penuh di kiri, sementara Runtime, Model/Effort, Workspace, dan Access tersusun rapi di rail kanan (otomatis turun di lebar sempit).',
    surfaceSummary: '3.6% lane + 1.9% rail',
    borderSummary: 'Single outer + vertical hairline',
    Component: VariantSideCockpit,
  },
  {
    id: 'F',
    name: 'Airy Capsule',
    tagline: 'Weightless compose capsule with detachable low-contrast pills below',
    note: 'Kapsul input hanya memuat tulis, attach, @/slash, voice, dan kirim. Seluruh pengaturan (device, model, effort, auth mode, project checkout, tools) menjadi pill lembut bebas-border di bawahnya.',
    surfaceSummary: 'Soft capsule + 4.8% pills',
    borderSummary: 'Inset hairline + soft lift',
    Component: VariantAiryCapsule,
  },
]
