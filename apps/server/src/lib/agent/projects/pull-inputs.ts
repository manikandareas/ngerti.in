import { z } from 'zod'
import { githubRepository, gitCommit, pullBranch, remoteName } from './pull-context'
import { repositoryPath } from './contracts'

const selectionFields = {
  repository: repositoryPath.optional(),
  headRemote: remoteName,
  baseRemote: remoteName,
  installationId: z.number().int().positive(),
}

export const pullSelectionInput = z.object(selectionFields).strict()
export const pullExpected = z
  .object({
    head: pullBranch,
    commit: gitCommit,
    headRepository: githubRepository,
    headRepositoryId: z.number().int().positive(),
    baseRepository: githubRepository,
    baseRepositoryId: z.number().int().positive(),
  })
  .strict()
export type PullTarget = z.infer<typeof pullExpected>
export const pullCreateInput = z
  .object({
    ...selectionFields,
    expected: pullExpected,
    operationId: z.string().uuid(),
    base: pullBranch,
    title: z.string().trim().min(1).max(256),
    body: z.string().max(32_000),
    draft: z.boolean(),
  })
  .strict()
export const pullNumberInput = z
  .object({ ...selectionFields, expected: pullExpected, number: z.number().int().positive() })
  .strict()
export const pullSettleInput = pullNumberInput.extend({ resourceId: z.string().uuid() }).strict()
export type PullSelection = z.infer<typeof pullSelectionInput>
export type PullCreate = z.infer<typeof pullCreateInput>
export type PullNumber = z.infer<typeof pullNumberInput>
