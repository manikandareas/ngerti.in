import type { Part } from './transcript'

type Tool = Extract<Part, { type: 'tool' }>
export type Block = Exclude<Part, { type: 'tool' | 'reasoning' | 'approval' }>

/**
 * What a bubble draws, in order. Its steps are one quiet line, so they are taken out here; an
 * approval has its own card at the end of the chat.
 */
export function blocksOf(parts: readonly Part[]): { blocks: Block[]; steps: Tool[] } {
  const blocks: Block[] = []
  const steps: Tool[] = []

  for (const part of parts) {
    if (part.type === 'tool') steps.push(part)
    if (part.type === 'tool' || part.type === 'reasoning' || part.type === 'approval') continue
    const last = blocks.at(-1)

    if (part.type === 'text' && last?.type === 'text')
      blocks[blocks.length - 1] = { ...last, text: `${last.text}\n\n${part.text}` }
    else blocks.push(part)
  }

  return { blocks, steps }
}

/** The words of a message, to copy, quote or share. */
export const textOf = (parts: readonly Part[]): string =>
  parts.flatMap((part) => (part.type === 'text' ? [part.text.trim()] : [])).join('\n\n')
