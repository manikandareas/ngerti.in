export type DraftMention =
  { start: number; name: string; userId: string } | { start: number; url: string }
export type ComposerDraft = {
  text: string
  filePaths: string[]
  folderPaths: string[]
  mentions?: DraftMention[]
  selection?: { anchor: number; focus: number }
}

export type StoredDraft = ComposerDraft & { updatedAt: number }

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

export function normalizeDraft(
  value: Partial<ComposerDraft> & { text: string },
  updatedAt: number,
): StoredDraft {
  return {
    text: value.text,
    filePaths: strings(value.filePaths),
    folderPaths: strings(value.folderPaths),
    ...(value.selection &&
    [value.selection.anchor, value.selection.focus].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= value.text.length,
    )
      ? { selection: { anchor: value.selection.anchor, focus: value.selection.focus } }
      : {}),
    ...(Array.isArray(value.mentions)
      ? {
          mentions: value.mentions
            .slice(0, 100)
            .filter(
              (row: DraftMention) =>
                row &&
                typeof row === 'object' &&
                Number.isSafeInteger(row.start) &&
                ('url' in row
                  ? typeof row.url === 'string'
                  : typeof row.name === 'string' && typeof row.userId === 'string'),
            ),
        }
      : {}),
    updatedAt,
  }
}
