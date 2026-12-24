import type { useComposer } from './useComposer.ts'
import type { TaskHomeProps } from '../../runtime/TaskHome'

export type ComposerModel = ReturnType<typeof useComposer>

/** A new task with no account anywhere connects one from the send button, not a picker. */
function needsFirstAccount(control: ComposerModel['runtimeControl']) {
  return (
    Boolean(control?.onConnectAgent) &&
    !control?.value &&
    !control?.options?.length &&
    !control?.loading &&
    !control?.error
  )
}

/** Which of its shapes the composer takes, and where the account controls go in it. */
export function composerLayout(
  composer: Pick<
    ComposerModel,
    'code' | 'hero' | 'readOnly' | 'sidebar' | 'credentialSelector' | 'runtimeControl'
  >,
  props: { variant?: 'compact' | 'hero' | 'bot'; taskHome?: TaskHomeProps },
) {
  const { readOnly, credentialSelector, runtimeControl } = composer
  const code = Boolean(composer.code)
  const taskHome = code ? undefined : props.taskHome
  const inline = !code && (props.variant === 'bot' || Boolean(taskHome))
  const showSetup = !readOnly || Boolean(taskHome ?? credentialSelector ?? runtimeControl?.onSelect)

  return {
    taskHome,
    /** One toolbar holds everything, the account controls included. */
    inline,
    hero: composer.hero || inline,
    showSetup,
    /** The account controls get a row of their own under the field. */
    setupRow: !code && !inline && showSetup,
    showPicker:
      Boolean(runtimeControl) &&
      !runtimeControl?.offlineAgent &&
      !(taskHome && needsFirstAccount(runtimeControl)),
  }
}

export type ComposerLayout = ReturnType<typeof composerLayout>

/**
 * Its width and side clearance are the ChatColumn's it sits in. Docked, its bottom gap
 * matches the content card's own (`pb-2` on the main pane) so the two columns end on the
 * same line. The hero leaves space between the heading and the editor.
 */
export function composerSpacing({
  code,
  hero,
  sidebar,
}: {
  code: boolean
  hero: boolean
  sidebar: boolean
}) {
  if (hero) return code ? '' : 'pt-5'

  return code || sidebar ? 'pb-2' : 'pb-3'
}
