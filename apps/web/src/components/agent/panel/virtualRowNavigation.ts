type Align = 'start' | 'center' | 'end' | 'auto'
export type RowRequest = { id: string; align: Align }

/** Reveal an offscreen anchor before an existing DOM-based jump/locate retries. */
export function revealVirtualRow(root: ParentNode, id: string, align: Align = 'center'): boolean {
  for (const list of root.querySelectorAll('[data-virtual-chat-rows]')) {
    const event = new CustomEvent<RowRequest>('ngertiin:reveal-chat-row', {
      detail: { id, align },
      cancelable: true,
    })

    if (!list.dispatchEvent(event)) return true
  }

  return false
}
