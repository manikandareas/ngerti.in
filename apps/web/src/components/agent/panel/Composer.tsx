import { useEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { toast } from '../../ui/toast'

import { loadComposerDraft } from './composerDrafts'

import { useCloudComposer } from '../../cloud/useCloudComposer'
import { TaskHome } from '../../runtime/TaskHome'

import { ComposerField } from './ComposerField'
import { composerLayout } from './composerLayout'
import { useComposer } from './useComposer.ts'

import type { ComposerProps } from './composerProps.ts'

export function Composer(props: ComposerProps) {
  const cloud = useCloudComposer(props)
  const composer = useComposer({
    ...props,
    onSend: cloud.send,
    launchBlock: cloud.issue ?? props.launchBlock,
  })

  // Every render, so a confirmed send meets the draft and account now on screen.
  useEffect(() => cloud.afterDecision(composer.actions.submit))
  const shell = useRef<HTMLDivElement>(null)
  const { state, actions, isEmpty, filePaths } = composer
  const layout = composerLayout(composer, props)

  const field = (
    <ComposerField
      composer={composer}
      layout={layout}
      shell={shell}
      cloudNote={cloud.note}
      cloudUsage={cloud.usage}
      newChat={props.newChat}
    />
  )

  const recover = props.recoverDraft

  if (!layout.taskHome)
    return (
      <>
        {recover &&
          !props.readOnly &&
          isEmpty &&
          !filePaths.length &&
          loadComposerDraft(recover.key) && (
            <button
              type="button"
              className="mb-1 max-w-full truncate rounded-lg bg-state-hover px-2.5 py-1.5 text-xs text-link hover:underline"
              onClick={() => {
                if (!composer.recoverDraft(recover.key))
                  toast.error(t('Could not restore this draft.'))
              }}
            >
              {recover.label}
            </button>
          )}
        {field}
      </>
    )

  return (
    <TaskHome
      {...layout.taskHome}
      ready={!isEmpty || filePaths.length > 0}
      showStarters={!state.hasEditorContent && !props.pendingSeed}
      onPick={(text) => actions.insertText(text, { appendToEnd: true })}
    >
      {field}
    </TaskHome>
  )
}
