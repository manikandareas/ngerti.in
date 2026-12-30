import { windowsRoot } from './project-path'
import { nativeCommand } from './native-command'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote } from './host'
import { PROJECT_FILE_PROGRAM } from './file-program'

export function projectFileCommand(root: string, input: Record<string, unknown>) {
  const encoded = Buffer.from(JSON.stringify({ ...input, root }), 'utf8').toString('base64')

  if (encoded.length > 94_000)
    throw new AppError(413, 'project_file_too_large', 'This text is too large for an inline edit.')
  if (windowsRoot(root)) return nativeCommand('file', { path: root, input })
  const args = quote(PROJECT_FILE_PROGRAM) + ' -- ' + quote(encoded)

  return (
    'runner=$(command -v node || command -v bun) || exit 23; exec "$runner" --input-type=module -e ' +
    args
  )
}
export function fileError(exitCode: number): never {
  if (exitCode === 17)
    throw new AppError(
      409,
      'project_file_changed',
      'This file changed since it was opened. Reload it before saving.',
    )
  if (exitCode === 18 || exitCode === 19)
    throw new AppError(
      403,
      'project_file_forbidden',
      'Choose a regular file inside this workspace.',
    )
  if (exitCode === 20)
    throw new AppError(
      413,
      'project_file_too_large',
      'This file exceeds the preview or edit limit.',
    )
  if (exitCode === 21)
    throw new AppError(404, 'project_file_missing', 'The file is no longer present.')
  if (exitCode === 22)
    throw new AppError(
      400,
      'project_file_type',
      'Choose a regular file or folder of the required type.',
    )
  if (exitCode === 25)
    throw new AppError(
      409,
      'project_editor_unavailable',
      'This application is unavailable on the checkout computer. Choose another editor or refresh the list.',
    )
  if (exitCode === 24)
    throw new AppError(
      409,
      'project_attachment_failed',
      'The attachment could not be downloaded completely. No file was added.',
    )
  throw new AppError(
    409,
    'project_file_unavailable',
    'The computer could not complete this file operation.',
  )
}
export function decode<T>(output: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(output))
  } catch {
    throw new AppError(
      502,
      'project_file_invalid',
      'The computer returned an invalid file response.',
    )
  }
}
