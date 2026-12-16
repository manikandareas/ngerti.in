import { isMac } from '../../../lib/platform'

import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

type Mode = 'char' | 'word' | 'line'

const isChip = (node: Node | null): node is HTMLElement =>
  node instanceof HTMLElement && node.contentEditable === 'false'

function placeCaret(editor: HTMLElement, range: Range, inputType: string) {
  const selection = window.getSelection()

  range.collapse(true)
  selection?.removeAllRanges()
  selection?.addRange(range)
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }))
}

/**
 * Backspace/Delete next to a mention chip removes it in one press, with the
 * space inserted after it (or, for a word delete, the blank run before it).
 * Browsers otherwise spend a press on that space, and WebKit another one on the
 * non-editable chip.
 */
function deleteAdjacentChip(editor: HTMLElement, backward: boolean, word: boolean) {
  const selection = window.getSelection()

  if (!selection?.isCollapsed || !selection.rangeCount) return false
  let { startContainer: node, startOffset: offset } = selection.getRangeAt(0)

  if (!editor.contains(node)) return false
  // A caret between child nodes (as left after picking a mention) reads as the edge of the adjacent text.
  const beside = node instanceof Text ? null : node.childNodes[backward ? offset - 1 : offset]

  if (beside instanceof Text) {
    node = beside
    offset = backward ? beside.length : 0
  }
  let sibling: Node | null
  let gap = 0

  if (node instanceof Text) {
    const side = backward ? node.data.slice(0, offset) : node.data.slice(offset)

    sibling = backward ? node.previousSibling : node.nextSibling
    if (side !== '') {
      const blank = side.trim() === ''

      if (!isChip(sibling) || !(word ? blank : backward && side === ' ')) return false
      gap = side.length
    }
  } else sibling = (backward ? node.childNodes[offset - 1] : node.childNodes[offset]) ?? null
  if (!isChip(sibling) || !sibling.parentNode) return false
  const parent = sibling.parentNode
  const index = Array.prototype.indexOf.call(parent.childNodes, sibling) as number

  if (gap && node instanceof Text) node.deleteData(backward ? offset - gap : offset, gap)
  sibling.remove()
  const range = document.createRange()

  range.setStart(parent, index)
  placeCaret(editor, range, backward ? 'deleteContentBackward' : 'deleteContentForward')

  return true
}

/**
 * ⌘⌫ / ⌘⌦ stop at a chip that starts (or ends) the line in Chrome and WebKit,
 * so a line that holds a chip is deleted here, up to the line break.
 * shortcut: logical lines, so a soft-wrapped line with a chip goes to its break, not its wrap point.
 */
function deleteLineWithChip(editor: HTMLElement, backward: boolean) {
  const selection = window.getSelection()

  if (!selection?.isCollapsed || !selection.rangeCount) return false
  const caret = selection.getRangeAt(0)
  const { startContainer: node, startOffset: offset } = caret

  if (!editor.contains(node)) return false
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_ALL, {
    acceptNode: (child) => {
      if (!isChip(child) && child.parentElement?.closest('[contenteditable="false"]'))
        return NodeFilter.FILTER_REJECT

      return child instanceof Text || isChip(child) || child.nodeName === 'BR'
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP
    },
  })
  const step = () => (backward ? walker.previousNode() : walker.nextNode())
  let current: Node | null

  if (node instanceof Text) {
    const side = backward ? node.data.slice(0, offset) : node.data.slice(offset)

    if (side.includes('\n')) return false
    walker.currentNode = node
    current = step()
  } else {
    current = node.childNodes[backward ? offset - 1 : offset] ?? null
    if (!(current instanceof Text || isChip(current) || current?.nodeName === 'BR')) return false
    walker.currentNode = current
  }
  const range = caret.cloneRange()
  let chip = false

  while (current && current.nodeName !== 'BR') {
    if (isChip(current)) {
      chip = true
      if (backward) range.setStartBefore(current)
      else range.setEndAfter(current)
    } else if (current instanceof Text) {
      const at = backward ? current.data.lastIndexOf('\n') : current.data.indexOf('\n')

      if (backward) range.setStart(current, at + 1)
      else range.setEnd(current, at === -1 ? current.length : at)
      if (at !== -1) break
    }
    current = step()
  }
  if (!chip) return false
  range.deleteContents()
  placeCaret(editor, range, backward ? 'deleteSoftLineBackward' : 'deleteSoftLineForward')

  return true
}

function deleteMode(e: ReactKeyboardEvent<HTMLElement>): Mode | null {
  if (e.shiftKey) return null
  const { altKey: alt, metaKey: meta, ctrlKey: ctrl } = e

  if (!alt && !meta && !ctrl) return 'char'
  if (isMac && meta && !alt && !ctrl) return 'line'
  if (isMac ? alt && !meta && !ctrl : ctrl && !alt && !meta) return 'word'

  return null
}

/** Backspace/Delete, by character, word (⌥ / Ctrl) or line (⌘), across mention chips. */
export function deleteChipOnKey(e: ReactKeyboardEvent<HTMLElement>) {
  if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.nativeEvent.isComposing) return false
  const mode = deleteMode(e)
  const backward = e.key === 'Backspace'
  const handled =
    mode === 'line'
      ? deleteLineWithChip(e.currentTarget, backward)
      : mode !== null && deleteAdjacentChip(e.currentTarget, backward, mode === 'word')

  if (handled) e.preventDefault()

  return handled
}
