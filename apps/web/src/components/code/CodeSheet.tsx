import { Modal } from '../Modal'

import { PixelGlyph } from './PixelGlyph'

import type { ReactNode } from 'react'

/**
 * The Code dialogs' shared frame: a pixel mark beside the title and one context line,
 * the work in the body, and a footer with a summary on the left and the actions on the right.
 */
export function CodeSheet({
  glyph,
  title,
  context,
  summary,
  actions,
  onClose,
  children,
}: {
  glyph: 'commit' | 'script'
  title: string
  context: ReactNode
  summary?: ReactNode
  actions: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={title}
      description={<span className="code-sheet-context">{context}</span>}
      headerLeading={
        <span className="code-sheet-mark cb-px-tile">
          <PixelGlyph name={glyph} />
        </span>
      }
      footer={
        <div className="code-sheet-footer">
          <div className="min-w-0 flex-1 truncate text-xs text-tertiary">{summary}</div>
          {actions}
        </div>
      }
    >
      <div className="code-sheet-body">{children}</div>
    </Modal>
  )
}

/** A presence-style pixel: lit amber (heads-up), lit green (on), or unlit (off). */
export function SheetLed({ tone }: { tone: 'wait' | 'on' | 'off' }) {
  return (
    <span
      aria-hidden
      className={tone === 'off' ? 'cb-led code-led-off' : `cb-led cb-led-${tone}`}
    />
  )
}
