// What the Files tab says about a file from its name alone.
import { File, FileCode, FileImage, FileJson, FileSpreadsheet, FileText } from 'lucide-react'

import type { LucideIcon } from 'lucide-react'

const KINDS: [RegExp, LucideIcon, string][] = [
  [/\.(md|mdx|txt)$/i, FileText, 'Document'],
  [/\.(ts|tsx|js|jsx|css|html|py|sh)$/i, FileCode, 'Code'],
  [/\.json$/i, FileJson, 'JSON'],
  [/\.(csv|tsv|xlsx)$/i, FileSpreadsheet, 'Spreadsheet'],
  [/\.(png|jpe?g|gif|webp|svg)$/i, FileImage, 'Image'],
]

export function kindOf(name: string): { Icon: LucideIcon; label: string } {
  const found = KINDS.find(([pattern]) => pattern.test(name))

  return found ? { Icon: found[1], label: found[2] } : { Icon: File, label: 'File' }
}

/** The folder's name as shown: the workspace root reads "Workspace". */
export function folderLabel(folders: string[], index: number) {
  return index === 0 ? 'Workspace' : folders[index]
}
