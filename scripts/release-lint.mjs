import { createRequire } from 'node:module'
import { resolve, relative } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Release correctness is mandatory. These are style, size, consistency, or
// React compiler optimization advisories; full lint still reports and rejects
// them in the separate repository-quality gate.
const STRUCTURAL_DEBT = new Set([
  '@stylistic/padding-line-between-statements',
  'max-lines',
  'import-x/consistent-type-specifier-style',
  '@typescript-eslint/array-type',
  '@typescript-eslint/no-unnecessary-boolean-literal-compare',
  '@typescript-eslint/no-unnecessary-template-expression',
  '@typescript-eslint/prefer-regexp-exec',
  'no-useless-escape',
  'prefer-const',
  'unicorn/throw-new-error',
  'unicorn/prefer-type-error',
  'unicorn/prefer-spread',
  'sonarjs/concise-regex',
  'sonarjs/function-return-type',
  'sonarjs/no-alphabetical-sort',
  'sonarjs/no-nested-template-literals',
  'sonarjs/no-redundant-optional',
  'sonarjs/no-selector-parameter',
  'sonarjs/prefer-specific-assertions',
  'sonarjs/public-static-readonly',
  'sonarjs/redundant-type-aliases',
  'react-refresh/only-export-components',
  'react-hooks/set-state-in-effect',
  'react-hooks/refs',
  'react-hooks/purity',
  'react-hooks/immutability',
  'react-hooks/preserve-manual-memoization',
])

const isPrototype = (path) =>
  /^src\/(?:gallery-[^/]+|sidebar-(?:prototype|redesign)|pixel-avatars)\//u.test(path)

// Specific, reviewed false positives. Counts are capped so an additional
// occurrence of a correctness diagnostic still fails the release gate.
const AUDITED = {
  server: {
    'src/lib/agent/projects/contracts.ts': { 'no-control-regex': 4 },
    'src/lib/agent/projects/git-read.ts': { 'no-control-regex': 1 },
    'src/lib/agent/projects/host.ts': { 'no-control-regex': 2 },
    'src/lib/agent/projects/multi-workspace.ts': { 'no-control-regex': 1 },
    'src/lib/agent/projects/provision.ts': { 'no-control-regex': 2 },
    'src/lib/agent/projects/pull-context.ts': { 'no-control-regex': 1 },
    'src/lib/agent/projects/repositories.ts': { 'no-control-regex': 1 },
    'src/lib/agent/projects/task-binding.ts': { 'no-control-regex': 1 },
    'src/lib/agent/projects/workspaces.ts': { 'no-control-regex': 2 },
    'src/lib/agent/routine-loop-config.ts': {
      'no-control-regex': 1, 'sonarjs/no-control-regex': 1,
    },
    // These fixtures assert that script URLs are rejected.
    'src/lib/claude-code-preview/runtime-release.test.ts': { 'no-script-url': 1 },
    'src/routes/teams/box-billing.test.ts': { 'no-script-url': 1 },
    // Zod's optional settings are checked for actual defined values.
    'src/lib/agent/tools-bot-management.ts': { 'sonarjs/different-types-comparison': 2 },
  },
  web: {
    // Nullable session IDs must be compared for the active UI owner.
    'src/app/workspace/ConversationSidebarTabs.tsx': { 'sonarjs/different-types-comparison': 2 },
    'src/app/workspace/WorkspaceConversationSurface.tsx': { 'sonarjs/different-types-comparison': 1 },
    // The immutable seed is hashed by code point, not displayed as graphemes.
    'src/components/agent/BotAvatarImage.tsx': { '@typescript-eslint/no-misused-spread': 1 },
    // Native confirm still asks for consent; replacing it is UI consistency debt.
    'src/views/cloud/composio-catalog.tsx': { 'no-restricted-properties': 1, 'no-restricted-globals': 1 },
    // The map is populated by the separate attachment transport.
    'src/workspace-attachment-store.ts': { 'sonarjs/no-empty-collection': 1 },
    // Preserve defensive defaults for callers that omit these arguments.
    'src/workspace-github.ts': { '@typescript-eslint/no-useless-default-assignment': 2 },
    // Reading offsetWidth forces the reflow that restarts the row's flash animation.
    'src/views/SettingsPage.tsx': { 'sonarjs/void-use': 1 },
  },
}

export function classifyLint(app, results, cwd) {
  const blocking = []
  const debt = []
  const audited = []
  let warnings = 0

  for (const result of results) {
    const file = relative(cwd, result.filePath).replaceAll('\\', '/')
    const remaining = { ...AUDITED[app]?.[file] }

    for (const message of result.messages) {
      if (message.severity !== 2) {
        warnings += 1
        continue
      }
      const finding = { file, line: message.line ?? 0, rule: message.ruleId ?? 'fatal', message: message.message }

      // Fatal/parsing failures always block, including in otherwise deferred files.
      if (message.fatal || !message.ruleId) blocking.push(finding)
      else if (STRUCTURAL_DEBT.has(message.ruleId) || (app === 'web' && isPrototype(file))) debt.push(finding)
      else if (remaining[message.ruleId] > 0) {
        remaining[message.ruleId]--
        audited.push(finding)
      }
      else blocking.push(finding)
    }
  }

  return { blocking, debt, audited, warnings }
}

async function main() {
  const app = process.argv[2]

  if (app !== 'server' && app !== 'web') throw new Error('Usage: node scripts/release-lint.mjs server|web [report.json]')
  const cwd = resolve('apps', app)
  const { ESLint } = createRequire(resolve(cwd, 'package.json'))('eslint')
  const lint = new ESLint({ cwd })
  const results = await lint.lintFiles(['.'])
  const report = classifyLint(app, results, cwd)

  if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(report, null, 2))
  const counts = {}

  for (const finding of report.debt) counts[finding.rule] = (counts[finding.rule] ?? 0) + 1
  console.log(`Release lint: ${report.blocking.length} correctness errors; ${report.debt.length} deferred style/structure or prototype errors; ${report.audited.length} audited exceptions; ${report.warnings} warnings.`)
  console.log('Deferred debt by rule:', JSON.stringify(counts))
  for (const finding of report.blocking) {
    // Keep the diagnostic and exact source location visible in the hosted log.
    console.error(`${finding.file}:${finding.line} [${finding.rule}] ${finding.message}`)
  }
  process.exitCode = report.blocking.length ? 1 : 0
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
