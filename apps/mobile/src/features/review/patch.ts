export type Hunk = {
  path: string
  about: string
  start: number
  lines: { kind: 'add' | 'del' | 'same'; text: string; line: number }[]
}

const HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/

/** The hunks of one file's patch. A removed line carries its number from before the change. */
export function parsePatch(path: string, patch: string): Hunk[] {
  const hunks: Hunk[] = []
  let before = 0
  let after = 0

  for (const row of patch.split('\n')) {
    const header = HEADER.exec(row)

    if (header) {
      before = Number(header[1])
      after = Number(header[2])
      hunks.push({ path, about: header[3].trim(), start: after, lines: [] })
      continue
    }
    const lines = hunks.at(-1)?.lines
    const text = row.slice(1)

    // File headers come before the first hunk, so they are skipped here.
    if (!lines) continue
    if (row.startsWith('+')) lines.push({ kind: 'add', text, line: after++ })
    else if (row.startsWith('-')) lines.push({ kind: 'del', text, line: before++ })
    else if (row.startsWith(' ')) {
      lines.push({ kind: 'same', text, line: after++ })
      before++
    }
  }

  return hunks
}
