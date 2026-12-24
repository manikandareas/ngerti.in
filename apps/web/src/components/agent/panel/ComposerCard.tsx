import clsx from 'clsx'

import { AttachmentChips } from './composerAttachments'
import { ComposerEditor } from './composerControls'
import { ComposerToolbar } from './ComposerToolbar'
import { ReadOnlyConversationNotice } from './ReadOnlyNotice'

import type { ComposerModel } from './composerLayout'
import type { ComponentProps } from 'react'

function DraftEditor({ composer, hero }: { composer: ComposerModel; hero: boolean }) {
  const { state, mentions, slash, actions, streaming } = composer

  return (
    <ComposerEditor
      hero={hero}
      streaming={streaming}
      hasEditorContent={state.hasEditorContent}
      canCompleteSuggestion={state.canCompleteSuggestion}
      displayedPlaceholder={state.displayedPlaceholder}
      placeholderRef={state.placeholderRef}
      editorRef={state.ref}
      onInput={() => {
        state.syncEmpty()
        mentions.onInput()
        slash.onInput()
      }}
      onKeyDown={(e) => {
        if (!slash.onKeyDown(e) && !mentions.onKeyDown(e)) actions.onKeyDown(e)
      }}
      onPaste={actions.onPaste}
      onCompositionStart={state.onCompositionStart}
      onCompositionEnd={() => {
        state.onCompositionEnd()
        mentions.onInput()
        slash.onInput()
      }}
    />
  )
}

/** The draft: its files, its text, and the toolbar that sends it. */
export function ComposerCard(props: ComponentProps<typeof ComposerToolbar>) {
  const { composer, layout } = props
  const { state, mentions, slash, fileBlock, filePaths, readOnly, readOnlyNotice } = composer

  return (
    <div
      className={clsx(
        'bc-card relative composer-surface',
        layout.hero ? 'px-4 pt-3.5 pb-2.5' : 'px-3.5 pt-3 pb-2',
      )}
    >
      {mentions.ui}
      {slash.ui}
      {fileBlock && (
        <p role="status" className="mb-2 text-xs text-secondary">
          {fileBlock}
        </p>
      )}
      {filePaths.length > 0 && (
        <AttachmentChips
          filePaths={filePaths}
          folderPaths={state.folderPaths}
          imageThumbs={state.imageThumbs}
          onRemove={state.removeAttachment}
        />
      )}
      {readOnly ? (
        <ReadOnlyConversationNotice
          activitySource={composer.activitySource}
          slackThread={composer.slackThread}
          action={readOnlyNotice?.action}
          secondary={readOnlyNotice?.secondary}
        />
      ) : (
        <DraftEditor composer={composer} hero={layout.hero} />
      )}
      <ComposerToolbar {...props} />
    </div>
  )
}
