import { maxZipBytes } from './workspace-download.ts'
import { request, withQuery, workspaceError, workspaceFetch } from './workspace-request.ts'

import type { BotImportPreview, BotImportTarget } from './api/bot-import-types'

const imports = '/agent/bot-imports'
const batchPath = (id: string) => `${imports}/${encodeURIComponent(id)}`

export async function previewWorkspaceBotImport(
  target: BotImportTarget,
  archive: File,
  newCopy = false,
): Promise<BotImportPreview> {
  if (archive.size > maxZipBytes) throw new Error('Choose a ZIP smaller than 100 MiB')
  const reply = await workspaceFetch(
    withQuery(`${imports}/preview`, {
      ...target,
      copyId: newCopy ? crypto.randomUUID() : undefined,
    }),
    'POST',
    archive,
    AbortSignal.timeout(120_000),
    { 'content-type': 'application/zip' },
  )

  if (!reply.ok) throw await workspaceError(reply)

  return reply.json()
}

// Transport and native picker adaptation of electron/agent/bot-import.ts.
export const workspaceBotImport = {
  agentChooseBotImport: async (target, newCopy) => {
    const picker = document.createElement('input')

    picker.type = 'file'
    picker.accept = '.zip,application/zip'
    const archive = await new Promise<File | undefined>((resolve) => {
      picker.addEventListener('change', () => resolve(picker.files?.[0]), { once: true })
      picker.addEventListener('cancel', () => resolve(undefined), { once: true })
      picker.click()
    })

    return archive ? previewWorkspaceBotImport(target, archive, newCopy) : null
  },
  agentGetBotImportStatus: (target, id) => request(withQuery(batchPath(id), target)),
  agentApplyBotImport: (target, id, selection) =>
    request(withQuery(`${batchPath(id)}/apply`, target), 'POST', selection, 120_000),
  agentSaveGrokExportSkill: async () => {
    const response = await workspaceFetch(
      `${imports}/export-skill`,
      'GET',
      undefined,
      AbortSignal.timeout(30_000),
    )

    if (!response.ok) throw await workspaceError(response)
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')

    link.href = url
    link.download = 'SKILL.md'
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1_000)
    }
  },
} satisfies Pick<
  Window['api'],
  'agentChooseBotImport' | 'agentGetBotImportStatus' | 'agentApplyBotImport' | 'agentSaveGrokExportSkill'
>
