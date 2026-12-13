import { parseAtlasError } from './api/errors.ts'
import { workspaceKnowledge } from './workspace-knowledge.ts'
import { request, withQuery } from './workspace-request.ts'

import type { LocalSkillInfo, LocalSkillImportOutcome } from './api/app-types'

const maxFileBytes = 10_000_000
const maxFiles = 200
const maxEntries = 5_000

type SelectedSkill = { info: LocalSkillInfo; files: Map<string, File> }
const selected = new Map<string, SelectedSkill>()
let selectionRevision = 0

export function clearWorkspaceLocalSkills() {
  selectionRevision++
  selected.clear()
}

function relativePath(file: File) {
  const path = file.webkitRelativePath || ''
  const parts = path.split('/')

  return parts.length > 1 && parts.every((part) =>
    part && part !== '.' && part !== '..' && !['.git', 'node_modules', '.DS_Store'].includes(part),
  ) ? path : null
}

// Browser folder selection provides only the files the person chose. Group them
// by the SKILL.md root, keeping the upstream review and sequential-upload flow.
export async function reviewWorkspaceSkills(files: File[]): Promise<LocalSkillInfo[]> {
  clearWorkspaceLocalSkills()
  const revision = selectionRevision

  if (files.length > maxEntries) throw new Error('Choose a smaller skills folder.')
  const roots = new Map<string, Map<string, File>>()

  for (const file of files) {
    const path = relativePath(file)

    if (path?.endsWith('/SKILL.md')) roots.set(path.slice(0, -9), new Map())
  }
  for (const file of files) {
    const path = relativePath(file)

    if (!path) continue
    let root = path.slice(0, path.lastIndexOf('/'))

    while (root && !roots.has(root)) root = root.slice(0, Math.max(0, root.lastIndexOf('/')))
    if (root) roots.get(root)!.set(path.slice(root.length + 1), file)
  }
  const next = new Map<string, SelectedSkill>()

  for (const [root, entries] of roots) {
    const name = root.split('/').pop()!
    const marker = entries.get('SKILL.md')

    if (!marker || marker.size > maxFileBytes || entries.size > maxFiles)
      throw new Error(`The skill ${name} exceeds the import limits.`)
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(await marker.slice(0, 16_384).text())?.[1]
    const description = frontmatter?.split(/\r?\n/u).find((line) => /^description\s*:/iu.test(line))
      ?.replace(/^description\s*:/iu, '').trim().replace(/^['"]|['"]$/gu, '').slice(0, 300) || null
    const reviewed = [...entries].sort(([a], [b]) =>
      a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b),
    )
    const id = `folder/${crypto.randomUUID()}`
    const info: LocalSkillInfo = {
      id,
      name,
      source: 'folder',
      path: root,
      linkedTo: null,
      description,
      files: reviewed.map(([relPath, file]) => ({
        relPath, realPath: `${root}/${relPath}`, size: file.size, outside: false,
      })),
      fileCount: entries.size,
      totalBytes: reviewed.reduce((sum, [, file]) => sum + file.size, 0),
      updatedAt: new Date(Math.max(...reviewed.map(([, file]) => file.lastModified))).toISOString(),
    }

    next.set(id, { info, files: entries })
  }
  if (revision !== selectionRevision) return []
  for (const [id, skill] of next) selected.set(id, skill)

  return [...selected.values()].map(({ info }) => info)
}

export const workspaceLocalSkills = {
  teamSkillsListLocal: async () => {
    clearWorkspaceLocalSkills()
    const revision = selectionRevision
    const picker = document.createElement('input')

    picker.type = 'file'
    picker.multiple = true
    picker.setAttribute('webkitdirectory', '')
    const files = await new Promise<File[]>((resolve) => {
      picker.addEventListener('change', () => resolve(Array.from(picker.files ?? [])), { once: true })
      picker.addEventListener('cancel', () => resolve([]), { once: true })
      picker.click()
    })

    return revision === selectionRevision ? reviewWorkspaceSkills(files) : []
  },
  teamSkillsImportLocal: async (teamId, scope, picks) => {
    const available = new Map(selected)

    clearWorkspaceLocalSkills()
    const listing = await workspaceKnowledge.teamSkillsListObjects(teamId, scope)
    const taken = new Set(listing.objects.map(({ key }) => /^skills\/([^/]+)\//u.exec(key)?.[1]))
    const outcomes: LocalSkillImportOutcome[] = []

    for (const pick of picks) {
      const skill = available.get(pick.id)

      available.delete(pick.id)
      const outcome: LocalSkillImportOutcome = {
        id: pick.id, name: skill?.info.name ?? pick.id, status: 'imported', keys: [], tooLarge: [],
      }

      if (!skill) {
        outcomes.push({ ...outcome, status: 'failed', reason: 'missing' })
        continue
      }
      if (taken.has(skill.info.name)) {
        outcomes.push({ ...outcome, status: 'skipped', reason: 'name_taken' })
        continue
      }
      const reviewed = new Map(pick.reviewed.map((file) => [file.relPath, file.realPath]))

      if (reviewed.size !== skill.info.files.length || skill.info.files.some((file) => reviewed.get(file.relPath) !== file.realPath)) {
        outcomes.push({ ...outcome, status: 'failed', reason: 'changed' })
        continue
      }
      try {
        for (const { relPath } of skill.info.files) {
          const file = skill.files.get(relPath)!

          if (file.size > maxFileBytes) {
            outcome.tooLarge.push(relPath)
            continue
          }
          const key = `skills/${skill.info.name}/${relPath}`
          const form = new FormData()

          form.set('key', key)
          form.set('file', file, file.name)
          await request(
            withQuery(`/teams/${encodeURIComponent(teamId)}/skills/object`, {
              scope: scope === 'personal' ? scope : undefined,
            }),
            'POST', form, 120_000,
          )
          outcome.keys.push(key)
          taken.add(skill.info.name)
        }
      } catch (error) {
        const failure = parseAtlasError(error)

        outcome.status = failure.code === 'reserved_skill_name' ? 'skipped' : 'failed'
        outcome.reason = failure.code === 'reserved_skill_name' ? 'builtin' : 'error'
        outcome.message = failure.message
      }
      outcomes.push(outcome)
    }

    return outcomes
  },
} satisfies Pick<Window['api'], 'teamSkillsListLocal' | 'teamSkillsImportLocal'>
