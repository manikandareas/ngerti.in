import type { Hunk } from './patch'
import type { ReviewFile, useFilePatch } from './use-review'

type Patch = Pick<ReturnType<typeof useFilePatch>, 'hunks' | 'truncated' | 'binary' | 'status'>
/** One screen of the reader: a hunk, or why a file has none. */
export type Page = {
  key: string
  file: ReviewFile
  /** Its place among the files. */
  at: number
  hunk?: Hunk
  /** Which hunk of the file this is, and of how many. */
  nth: number
  of: number
  why?: 'loading' | 'binary' | 'big' | 'empty' | 'offline' | 'failed'
}

function whyNone(file: ReviewFile, patch?: Patch): Page['why'] {
  if (file.binary || patch?.binary) return 'binary'
  if (!patch || patch.status === 'loading') return 'loading'
  if (patch.status === 'offline') return 'offline'
  if (patch.status !== 'ready') return 'failed'

  return patch.truncated ? 'big' : 'empty'
}

/** Files that are not read yet have one page, so nothing before the open page ever moves. */
export function pagesOf(files: readonly ReviewFile[], patches: readonly (Patch | undefined)[]) {
  return files.flatMap((file, at): Page[] => {
    const patch = patches[at]
    const hunks = patch?.truncated ? [] : (patch?.hunks ?? [])

    if (!hunks.length)
      return [{ key: file.path, file, at, nth: 1, of: 1, why: whyNone(file, patch) }]

    return hunks.map((hunk, i) => ({
      key: `${file.path} ${String(i)}`,
      file,
      at,
      hunk,
      nth: i + 1,
      of: hunks.length,
    }))
  })
}
