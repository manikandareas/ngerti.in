import { tool } from 'ai'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { getSkillManifest } from './skill-store/service'
import { requireScopeAccess, scopeInput } from './tools-team-skills-access'
import type { SkillScopeName } from './tools-team-skills-access'

export const label = z
  .string()
  .min(1)
  .max(160)
  .describe('Short human-readable description of this single action, shown to the user as a step.')

export async function run<T>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: `${err.code}: ${err.message}` }
    throw err
  }
}

export type ScopeAccess = (
  scope: SkillScopeName,
  write: boolean,
) => ReturnType<typeof requireScopeAccess>

export function createSkillListTool(access: ScopeAccess) {
  return tool({
    description:
      'List the skills stored in one scope: the team store (default) or, with `scope: "personal"`, the conversation owner\'s personal skills. Read-only. ' +
      'Use before `skill_create` or `skill_upsert` to see what already exists, or to discover personal skills not registered by the native runtime. Builtin skills are not listed.',
    inputSchema: z.object({ label, scope: scopeInput }),
    execute: async (input) =>
      run(async () => {
        const resolved = await access(input.scope, false)

        if (!resolved.ok) return resolved
        const manifest = await getSkillManifest(resolved.scope)

        return {
          ok: true,
          scope: resolved.scope,
          skills: manifest.skills.map((skill) => ({
            name: skill.name,
            description: skill.description,
            fileCount: skill.fileCount,
          })),
          truncated: manifest.truncated,
        }
      }),
  })
}
