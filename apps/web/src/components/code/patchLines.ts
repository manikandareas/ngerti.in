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

export type PatchRow = { both?: PatchLine; left?: PatchLine; right?: PatchLine }
export function pairLines(lines: PatchLine[]): PatchRow[] {
  const rows: PatchRow[] = []

  for (let i = 0; i < lines.length;) {
    const line = lines[i]

    if (!line.old && !line.next) {
      rows.push({ both: line })
      i++
      continue
    }
    if (line.old && line.next) {
      rows.push({ left: line, right: line })
      i++
      continue
    }
    const removed = i

    while (lines[i]?.old && !lines[i]?.next) i++
    const added = i

    while (lines[i]?.next && !lines[i]?.old) i++
    for (let j = 0; j < Math.max(added - removed, i - added); j++)
      rows.push({
        left: removed + j < added ? lines[removed + j] : undefined,
        right: added + j < i ? lines[added + j] : undefined,
      })
  }

  return rows
}
