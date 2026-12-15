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
  return scanPatch(patch)
}

// A cross-file search only needs matching rows. Avoid allocating a PatchLine for every row.
export function searchPatch(patch: string, term: string, match: (index: number, text: string) => boolean) {
  scanPatch(patch, { term, match })
}

function scanPatch(patch: string, search?: { term: string; match: (index: number, text: string) => boolean }) {
  const lines: PatchLine[] = []
  let old = 0,
    next = 0,
    block = 0
  const hunks: number[] = []

  let index = 0
  let start = 0

  while (start < patch.length) {
    const newline = patch.indexOf('\n', start)
    const end = newline === -1 ? patch.length : newline
    const text = patch.slice(start, end)

    start = end + 1
    if (!text && block) continue
    const match = text.startsWith('@@ ') && /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    let before = 0
    let after = 0

    if (match) {
      old = Number(match[1])
      next = Number(match[2])
      block++
      if (!search) hunks.push(index)
    } else if (text.startsWith('diff --git ')) {
      old = 0
      next = 0
    } else if (block) {
      if (old && (text.startsWith(' ') || text.startsWith('-'))) before = old++
      if (next && (text.startsWith(' ') || text.startsWith('+'))) after = next++
    }
    if (search) {
      if ((before || after) && text.toLowerCase().includes(search.term) && !search.match(index, text))
        break
    } else {
      const line: PatchLine = { text, index }

      if (match) line.hunk = block
      if (before) line.old = before
      if (after) line.next = after
      lines.push(line)
    }
    index++
  }
  if (!patch && !search) lines.push({ text: '', index: 0 })

  return { lines, hunks }
}
