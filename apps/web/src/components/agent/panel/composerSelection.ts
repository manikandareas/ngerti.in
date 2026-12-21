import { focusAtEnd, serializeNode } from './composerSerialize.ts'
import type { ComposerDraft } from './composerDrafts.ts'

type DraftRange = NonNullable<ComposerDraft['selection']>

export type ComposerTrigger = '/' | '@' | '$'

/** Start a picker without replacing selected draft text or splitting a chip. */
export function insertComposerTrigger(el: HTMLDivElement, trigger: ComposerTrigger) {
  const cursor = el.ownerDocument.getSelection()

  if (!cursor?.rangeCount || !el.contains(cursor.focusNode)) return
  cursor.collapseToEnd()
  const range = cursor.getRangeAt(0)
  const before = range.cloneRange()

  before.setStart(el, 0)
  const prefix = /\S$/.test(before.toString()) ? ' ' : ''
  const token = document.createTextNode(prefix + trigger)

  range.insertNode(token)
  // Both pickers read a text-node offset, not a position between elements.
  cursor.collapse(token, token.length)

  return token
}

// Store offsets in the serialized prompt. A chip's painted label can change
// while its underlying URL, file or pasted text stays the same.
function offsetFromStart(root: HTMLElement, node: Node, offset: number) {
  let length =
    node.nodeType === Node.TEXT_NODE
      ? offset
      : Array.from(node.childNodes)
          .slice(0, offset)
          .reduce((total, child) => total + serializeNode(child).length, 0)

  for (let part: Node | null = node; part && part !== root; part = part.parentNode) {
    if (part.nodeName === 'DIV' || part.nodeName === 'P') length++
    for (let previous = part.previousSibling; previous; previous = previous.previousSibling)
      length += serializeNode(previous).length
  }

  return length
}

export function draftSelection(el: HTMLDivElement): DraftRange | undefined {
  const cursor = el.ownerDocument?.getSelection()

  if (
    !cursor?.anchorNode ||
    !cursor.focusNode ||
    !el.contains(cursor.anchorNode) ||
    !el.contains(cursor.focusNode)
  )
    return
  const anchor = offsetFromStart(el, cursor.anchorNode, cursor.anchorOffset)
  const focus = cursor.isCollapsed
    ? anchor
    : offsetFromStart(el, cursor.focusNode, cursor.focusOffset)

  return { anchor, focus }
}

// Restored drafts consist of text, line breaks and non-editable chips.
function boundary(el: HTMLDivElement, offset: number): [Node, number] {
  for (const [index, node] of el.childNodes.entries()) {
    if (!offset) return [el, index]
    const length = serializeNode(node).length

    if (offset <= length) {
      if (node.nodeType === Node.TEXT_NODE) return [node, offset]

      return [el, index + 1]
    }
    offset -= length
  }

  return [el, el.childNodes.length]
}

export function focusDraft(el: HTMLDivElement, selection?: DraftRange) {
  const cursor = el.ownerDocument.getSelection()

  if (!selection || !cursor) return focusAtEnd(el)
  el.focus({ preventScroll: true })
  const [anchor, from] = boundary(el, selection.anchor)
  const [focus, to] = boundary(el, selection.focus)

  cursor.setBaseAndExtent(anchor, from, focus, to)
}
