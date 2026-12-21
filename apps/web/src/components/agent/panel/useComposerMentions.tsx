import { useMentionOptions } from './useMentionOptions'
import { useState } from 'react'
import type { ComposerContext } from './useCodeReferences'
import { taskMode } from '../../../app/workspace/code/workMode'
import { api } from '../../../api'
import { t } from '../../../i18n'
import { agentAvatarPick, isBotRow } from '../../../lib/agentAvatarChoices'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { needsComputerUse } from '../computerUse'
import { ComputerUseConfirm } from '../ComputerUseConfirm'
import { mentionQuery } from './composerMention'
import { mentionedMembers, optionChip } from './composerMentionChips'
import { MentionPicker } from './composerMentionOptions'
import { announceTimelineChange } from './timelineEvents'
import type { ComputerUseRequest } from '../computerUse'
import type { ComposerSend, MentionOption } from './composerMentionChips'
import type { CredentialSelectorControl } from './credentialSections'
import type { TeamMember } from '../../../types'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'

/** The text node the caret sits in and the text before it, when inside `el`. */
function caretText(el: HTMLElement): { node: Text; offset: number } | null {
  const sel = window.getSelection()
  const node = sel?.anchorNode

  if (!sel?.isCollapsed || node?.nodeType !== Node.TEXT_NODE || !el.contains(node)) return null

  return { node: node as Text, offset: sel.anchorOffset }
}

/**
 * `@` mentions in the composer: an autocomplete while typing over teammates
 * and the viewer's own other sessions. A teammate becomes a chip that sends as
 * `@Name` and — like Slack — an offer to invite anyone mentioned who is not in
 * the session yet, asked after the message is sent so the message itself never
 * waits on it. A session becomes the same link chip a pasted session URL does,
 * so the agent receives its canonical link and can read it. A device sends as
 * `@Label` and is turned on for the session, so the agent may run on it.
 */
export function useComposerMentions(
  editorRef: RefObject<HTMLDivElement | null>,
  onEdited: () => void,
  scope?: {
    teamId: string
    sessionId?: string
    /** A chat's own people and agents: only those people are offered, and not the sender. */
    only?: { agentIds: string[]; selfId: string }
  },
  credentials?: Pick<CredentialSelectorControl, 'options' | 'value' | 'onChange'>,
  context?: ComposerContext,
  dismissTrigger?: () => void,
) {
  const [token, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const [anchor, setAnchor] = useState<{
    getBoundingClientRect: () => DOMRect
    contextElement: HTMLElement
    fromMenu?: boolean
  } | null>(null)
  const [uninvited, setUninvited] = useState<TeamMember[]>([])
  const [computerUse, setComputerUse] = useState<ComputerUseRequest | null>(null)
  const { teamId, chats, members, matches } = useMentionOptions(token, scope, credentials, context)

  function dismiss() {
    setQuery(null)
    if (anchor?.fromMenu) dismissTrigger?.()
  }

  function onInput(fromMenu = false) {
    const el = editorRef.current
    const caret = el && caretText(el)
    const before = caret && scope ? caret.node.data.slice(0, caret.offset) : ''
    const mention = mentionQuery(before)
    const next =
      mention !== null
        ? '@' + mention
        : context
          ? (/(?:^|\s)([#$][^\s#$]{0,60})$/.exec(before)?.[1] ?? null)
          : null

    setQuery(next)
    setActive(0)
    if (next === null || !el || !caret) return
    if (fromMenu || (anchor?.fromMenu && token?.[0] === next[0])) {
      const shell = el.closest<HTMLElement>('.bc-shell') ?? el

      setAnchor({
        getBoundingClientRect: () => shell.getBoundingClientRect(),
        contextElement: shell,
        fromMenu: true,
      })

      return
    }
    const range = document.createRange()

    range.setStart(caret.node, caret.offset)
    range.collapse(true)
    setAnchor({ getBoundingClientRect: () => range.getBoundingClientRect(), contextElement: el })
  }

  function select(option: MentionOption) {
    const el = editorRef.current
    const caret = el && caretText(el)

    if (!caret || !token || !scope || !caret.node.data.slice(0, caret.offset).endsWith(token))
      return
    const range = document.createRange()

    range.setStart(caret.node, caret.offset - token.length)
    range.setEnd(caret.node, caret.offset)
    range.deleteContents()
    insertOption(option, range)
  }

  function dropTask(key: string) {
    const el = editorRef.current

    if (!scope || !el || chats.isError) return false
    const session = chats.data?.find((row) => 'agent-session:' + row.sessionId === key)

    if (
      !session ||
      session.sessionId === scope.sessionId ||
      session.archivedAt ||
      session.triggerRun ||
      session.kind === 'channel' ||
      isBotRow(session) ||
      taskMode(session) !== 'code'
    )
      return false
    el.focus()
    const range = document.createRange()

    range.selectNodeContents(el)
    range.collapse(false)
    insertOption({ kind: 'code', session }, range)

    return true
  }

  function insertOption(option: MentionOption, range: Range) {
    if (!scope) return
    const chip = optionChip(option, scope.teamId, scope.only?.agentIds)

    if (
      option.kind === 'device' &&
      credentials &&
      !credentials.value.deviceIds.includes(option.device.deviceId)
    ) {
      credentials.onChange({
        ...credentials.value,
        deviceIds: [...credentials.value.deviceIds, option.device.deviceId],
      })
    }

    range.insertNode(chip)
    const trailing = document.createTextNode(' ')

    chip.after(trailing)
    range.setStartAfter(trailing)
    range.collapse(true)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    setQuery(null)
    onEdited()
  }

  /** Handles the picker's keys; true when the key was its to take. */
  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): boolean {
    // An IME's Enter confirms its candidate, not a member.
    if (
      e.nativeEvent.isComposing ||
      e.nativeEvent.keyCode === 229 ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return false
    if (token && e.key === 'Escape') {
      dismiss()
      e.preventDefault()
      e.stopPropagation()

      return true
    }
    if (matches.length === 0) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1

      setActive((index) => (index + step + matches.length) % matches.length)
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      select(matches[active] ?? matches[0])
    } else return false
    e.preventDefault()

    return true
  }

  async function offerInvites(ids: string[]) {
    if (!scope?.sessionId || ids.length === 0) return
    const { participants } = await api.agentGetConversationParticipants(
      scope.sessionId,
      scope.teamId,
    )
    const joined = new Set(participants.map((participant) => participant.id))

    setUninvited(members.filter((m) => ids.includes(m.id) && !joined.has(m.id)))
  }

  /** Read the mentions before the composer clears; ask about them once sent. */
  function wrapSend(send: ComposerSend): ComposerSend {
    return (text, filePaths, _mentions, options) => {
      const mentions = mentionedMembers(editorRef.current)
      const ids = mentions.map((mention) => mention.id)
      const accepted = send(text, filePaths, mentions, options)

      setQuery(null)
      // Only a message that went out addresses anyone; a refused send leaves
      // the chips in the composer and nobody uninvited.
      if (accepted) offerInvites(ids).catch(() => setUninvited([]))

      return accepted
    }
  }

  const bot = Boolean(scope?.sessionId && agentAvatarPick(scope.sessionId))

  const names = uninvited.map((member) => member.name || member.email)
  const ui = (
    <>
      <MentionPicker
        allDevices={credentials?.options.devices ?? []}
        options={matches}
        active={active}
        anchor={anchor}
        onSelect={select}
        onActive={setActive}
        fromMenu={Boolean(token && anchor?.fromMenu)}
        onClose={dismiss}
      />
      <AppAlertDialog
        open={uninvited.length > 0}
        title={
          uninvited.length === 1
            ? bot
              ? t('Invite {name} to this Bot?', { name: names[0] })
              : t('Invite {name} to this task?', { name: names[0] })
            : bot
              ? t('Invite {n} people to this Bot?', { n: String(uninvited.length) })
              : t('Invite {n} people to this task?', { n: String(uninvited.length) })
        }
        description={
          bot
            ? t('You mentioned {names}, but they are not in this Bot yet.', {
                names: names.join(', '),
              })
            : t('You mentioned {names}, but they are not in this task yet.', {
                names: names.join(', '),
              })
        }
        confirmLabel={t('Invite')}
        cancelLabel={t("Don't invite")}
        onConfirm={async () => {
          if (!scope?.sessionId) return
          const { sessionId } = scope
          const ids = uninvited.map((member) => member.id)
          const invite = (grantComputerUse?: boolean) =>
            api
              .agentInviteConversationParticipants(sessionId, teamId, ids, grantComputerUse)
              .then(() => announceTimelineChange(sessionId))

          await invite().catch((err: unknown) => {
            if (!needsComputerUse(err)) throw err
            setComputerUse({ count: ids.length, confirm: () => invite(true) })
          })
        }}
        onClose={() => setUninvited([])}
      />
      <ComputerUseConfirm request={computerUse} onClose={() => setComputerUse(null)} />
    </>
  )

  return { onInput, onKeyDown, dropTask, wrapSend, ui }
}
