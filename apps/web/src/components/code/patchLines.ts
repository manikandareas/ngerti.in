// Parse Git's unified output. Never infer line coordinates from headers or the
// "\ No newline" marker. Context rows have both an old and a new coordinate.
export type PatchLine = {
  text: string
  index: number
  old?: number
  next?: number
  hunk?: number
}

export function patchLines(patch: string) {
  const lines: PatchLine[] = []
  let old = 0,
    next = 0,
    block = 0
  const hunks: number[] = []

  for (const text of patch.replace(/\n$/, '').split('\n')) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    const line: PatchLine = { text, index: lines.length }

    if (match) {
      old = Number(match[1])
      next = Number(match[2])
      line.hunk = ++block
      hunks.push(line.index)
    } else if (text.startsWith('diff --git ')) {
      old = 0
      next = 0
    } else if (block) {
      if (old && (text.startsWith(' ') || text.startsWith('-'))) line.old = old++
      if (next && (text.startsWith(' ') || text.startsWith('+'))) line.next = next++
    }
    if (!block || line.hunk || line.old || line.next || text) lines.push(line)
  }

  return { lines, hunks }
}
