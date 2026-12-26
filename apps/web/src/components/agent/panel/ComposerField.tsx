import { taskMentionTargets } from '../../../app/workspace/code/taskDrop'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'

import { clearAgentMenuRequest } from './agentMenuRequest'
import { ComposerCard } from './ComposerCard'
import { ComposerCodeContext } from './ComposerCodeContext'
import { composerSpacing } from './composerLayout'
import { CredentialSelectorButton } from './CredentialSelectorButton'
import { AgentStatusBanner } from './ReadOnlyNotice'
import { RuntimeSelector } from './RuntimeSelector'

import type { ComposerLayout, ComposerModel } from './composerLayout'
import type { ReactNode, RefObject } from 'react'

type FieldProps = { composer: ComposerModel; layout: ComposerLayout }

function RuntimePicker({ composer, layout: { inline, hero } }: FieldProps) {
  const { runtimeControl, code, agentMenuOpen, agentMenuRequested, setAgentMenuOpen } = composer

  if (!runtimeControl) return null
  const pickerPresentation = code ? 'code' : 'account'

  return (
    <RuntimeSelector
      {...runtimeControl}
      presentation={inline ? 'inline' : pickerPresentation}
      menuOpen={agentMenuOpen || agentMenuRequested}
      onMenuOpenChange={(open) => {
        setAgentMenuOpen(open)
        if (!open) clearAgentMenuRequest()
      }}
      hero={hero}
    />
  )
}

function ConnectionTools({ composer, layout: { hero } }: FieldProps) {
  const { credentialSelector, setupAction } = composer

  return (
    <>
      {setupAction}
      {credentialSelector && <CredentialSelectorButton {...credentialSelector} hero={hero} />}
    </>
  )
}

/** Warnings that need attention before sending. */
function ComposerNotes({ composer, layout, cloudNote }: FieldProps & { cloudNote: ReactNode }) {
  const { runtimeControl, switchAgent } = composer

  return (
    <>
      {cloudNote}
      {runtimeControl && (
        <AgentStatusBanner
          control={runtimeControl}
          hero={layout.hero}
          onSwitchAgent={switchAgent}
        />
      )}
    </>
  )
}

function SetupRow({
  runtimePicker,
  connectionTools,
}: {
  runtimePicker: ReactNode
  connectionTools: ReactNode
}) {
  if (!runtimePicker && !connectionTools) return null

  return (
    <div className="chat-composer-setup flex min-w-0 flex-wrap items-center gap-1">
      {runtimePicker}
      <div className="flex-1" />
      {connectionTools}
    </div>
  )
}

/** The composer itself, with the notes above it and its account controls. */
export function ComposerField({
  composer,
  layout,
  shell,
  cloudNote,
  cloudUsage,
  newChat,
}: FieldProps & {
  shell: RefObject<HTMLDivElement | null>
  cloudNote: ReactNode
  cloudUsage: ReactNode
  newChat?: boolean
}) {
  const { code, readOnly, mentionScope, mentions, state } = composer
  const { hero, inline, showSetup } = layout
  const takesTasks = Boolean(mentionScope) && !readOnly
  const runtimePicker = layout.showPicker && <RuntimePicker composer={composer} layout={layout} />
  const connectionTools = (composer.credentialSelector ?? composer.setupAction) && (
    <ConnectionTools composer={composer} layout={layout} />
  )

  return (
    <div
      data-task-composer={takesTasks || undefined}
      ref={(element) => {
        if (element && takesTasks)
          taskMentionTargets.set(element, (key) => {
            if (!state.composingRef.current && !mentions.dropTask(key))
              toast.error(t('Choose another accessible task to mention.'))
          })
      }}
      data-plain-prompt-links={code && composer.preferences.links === 'plain' ? true : undefined}
      className={composerSpacing({
        code: Boolean(code),
        hero: composer.hero,
        sidebar: composer.sidebar,
      })}
    >
      <div
        className="bc-container relative w-full"
        data-new-task={layout.taskHome ? '' : undefined}
      >
        {!readOnly && <ComposerNotes composer={composer} layout={layout} cloudNote={cloudNote} />}
        <div ref={shell} className="bc-shell" data-inline-toolbar={inline || undefined}>
          <ComposerCard
            composer={composer}
            layout={layout}
            shell={shell}
            cloudUsage={cloudUsage}
            runtimePicker={runtimePicker}
            connectionTools={connectionTools}
          />
          {layout.setupRow && (
            <SetupRow runtimePicker={runtimePicker} connectionTools={connectionTools} />
          )}
        </div>
        {code && showSetup && (
          <ComposerCodeContext
            teamId={mentionScope?.teamId}
            newChat={newChat}
            readOnly={readOnly}
            hero={hero}
            bypassControl={composer.bypassControl}
            runtimePicker={runtimePicker}
            connectionTools={connectionTools}
          />
        )}
      </div>
    </div>
  )
}
