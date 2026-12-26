import clsx from 'clsx'
import { Fragment } from 'react'

import { runtimeAllows } from '../../../lib/runtimeExecution'

import { ComposerSendControls, ComposerTools } from './composerControls'
import { BypassControlMenu, ComposerAttachmentMenu } from './composerMenus'
import { ModelSelector } from './ModelSelector'

import type { ComposerLayout, ComposerModel } from './composerLayout'
import type { ReactNode, RefObject } from 'react'

type ToolbarProps = {
  composer: ComposerModel
  layout: ComposerLayout
  /** The box the attachment menu opens against. */
  shell: RefObject<HTMLDivElement | null>
  runtimePicker: ReactNode
  cloudUsage: ReactNode
  connectionTools: ReactNode
}

function DraftTools({
  composer,
  layout: { inline, hero },
  shell,
  cloudUsage,
  runtimePicker,
}: Omit<ToolbarProps, 'connectionTools'>) {
  const { state, stash, slash, mentionScope, code, actions, bypassControl } = composer
  const Tools = inline ? Fragment : ComposerTools

  return (
    <Tools>
      <ComposerAttachmentMenu
        anchor={shell}
        stash={stash}
        open={state.attachmentMenuOpen}
        onOpenChange={state.setAttachmentMenuOpen}
        hero={hero}
        commands={slash.available}
        mentions={Boolean(mentionScope)}
        skills={Boolean(code && mentionScope)}
        onTrigger={composer.openPicker}
        onSelectAttachment={actions.selectAttachment}
        onSelectFolderAttachment={actions.selectFolderAttachment}
      />
      {cloudUsage}
      {code && runtimePicker}
      {!code && bypassControl && <BypassControlMenu bypassControl={bypassControl} hero={hero} />}
    </Tools>
  )
}

function ModelControl({ composer, hero }: { composer: ComposerModel; hero: boolean }) {
  const { modelSession, modelControl, newConversationModelControl } = composer

  if (!modelSession) return <>{newConversationModelControl}</>

  return (
    <ModelSelector
      control={modelControl}
      disabled={Boolean(modelSession.lockedHint)}
      disabledHint={modelSession.lockedHint}
      hero={hero}
    />
  )
}

function SubmitControls({ composer, hero }: { composer: ComposerModel; hero: boolean }) {
  const { runtimeState, executing, code, preferences, fileBlock, actions, state } = composer

  return (
    <ComposerSendControls
      runtimeCanCancel={composer.runtimeCanCancel}
      canSteer={runtimeAllows(runtimeState, 'steer') && !runtimeAllows(runtimeState, 'reply')}
      executing={executing}
      hero={hero}
      readOnly={composer.readOnly}
      slackThread={composer.slackThread}
      hasQueueablePayload={!(composer.isEmpty && composer.filePaths.length === 0)}
      sendDisabled={composer.sendDisabled}
      sendBlockedReason={fileBlock ?? composer.agentSendBlock ?? composer.runtimeSendBlock}
      onConnectAgent={composer.runtimeControl?.onConnectAgent}
      queueFirst={Boolean(code) && executing && preferences.followUp === 'queue'}
      onSubmit={() => actions.submit()}
      onQueue={() => actions.submit('queue')}
      onStop={composer.onStop}
      voice={
        code && preferences.voice === 'off'
          ? undefined
          : { editor: state.ref, teamId: composer.mentionScope?.teamId }
      }
    />
  )
}

/** The row under the editor: what to add, what runs it, and send. */
export function ComposerToolbar({
  composer,
  layout,
  cloudUsage,
  shell,
  runtimePicker,
  connectionTools,
}: ToolbarProps) {
  const { readOnly, slackThread } = composer
  const { inline, hero, showSetup } = layout

  return (
    <div
      className={clsx(
        '@container mt-1 flex min-w-0 gap-1',
        inline ? 'flex-wrap items-center @[640px]:gap-2' : 'items-start @[320px]:gap-2',
      )}
      data-read-only={readOnly || undefined}
    >
      {!readOnly && (
        <DraftTools
          composer={composer}
          layout={layout}
          shell={shell}
          cloudUsage={cloudUsage}
          runtimePicker={runtimePicker}
        />
      )}
      {inline && showSetup && runtimePicker}
      {!readOnly && <ModelControl composer={composer} hero={hero} />}
      <div
        className={inline ? 'ml-auto flex flex-wrap items-center justify-end gap-1' : 'contents'}
      >
        {inline && showSetup && connectionTools}
        {(!readOnly || slackThread) && <SubmitControls composer={composer} hero={hero} />}
      </div>
    </div>
  )
}
