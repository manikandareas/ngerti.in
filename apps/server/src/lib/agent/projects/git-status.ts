export function parseGitStatus(output: string) {
  const fields = output.split('\0')
  const branch = fields[0]?.startsWith('## ') ? fields.shift()!.slice(3) : ''
  const files: { path: string; index: string; worktree: string; oldPath?: string }[] = []

  for (let i = 0; i < fields.length - 1; i++) {
    const field = fields[i]

    if (!field || field.length < 4 || field[2] !== ' ') continue
    const entry: (typeof files)[number] = {
      path: field.slice(3),
      index: field.charAt(0),
      worktree: field.charAt(1),
    }

    if (/[RC]/.test(entry.index + entry.worktree)) entry.oldPath = fields[++i]
    files.push(entry)
  }

  return { branch, files, truncated: Boolean(output && !output.endsWith('\0')) }
}

export type GitChange = {
  path: string
  status: string
  oldPath?: string
  added?: number
  removed?: number
  binary?: boolean
}
export function parseGitChanges(names: string, numbers: string) {
  const fields = names.split('\0')
  const files: GitChange[] = []

  for (let index = 0; index < fields.length - 1;) {
    const status = fields[index++]

    if (!status) break
    const path = fields[index++]

    if (!path) break
    if (/^[RC]/.test(status)) {
      const renamed = fields[index++]

      if (!renamed) break
      files.push({ path: renamed, oldPath: path, status })
    } else files.push({ path, status })
  }
  const byPath = new Map(files.map((file) => [file.path, file]))
  const stats = numbers.split('\0')

  for (let index = 0; index < stats.length - 1;) {
    const field = stats[index++]

    if (!field) break
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(field)

    if (!match) continue
    let path = match[3]

    if (!path) {
      index++ // old path
      path = stats[index++]
    }
    const file = path ? byPath.get(path) : undefined

    if (!file) continue
    if (match[1] === '-' || match[2] === '-') file.binary = true
    else {
      file.added = Number(match[1])
      file.removed = Number(match[2])
    }
  }

  return {
    files,
    truncated: Boolean((names && !names.endsWith('\0')) || (numbers && !numbers.endsWith('\0'))),
  }
}
