import { logError } from '@/lib/observability'
import { trackAgentProducer } from '../producer-drain'
import type { acquireCheckoutLease } from './checkout-leases'
import type { captureProjectSnapshot } from './snapshots'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { ProjectSnapshot } from './snapshots'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import {
  nativeProjectRunKey,
  projectRuns,
  checkpointRef,
  nativeProjectExecution,
} from './project-run-store'
import type { NativeProjectExecution, ProjectRun, RepositoryCheckpoint } from './project-run-store'

export type CaptureOptions = {
  origin?: 'runtime'
  native?: NativeProjectExecution
  nativeSessionId?: string
  promptMessageId?: string
  existing?: ProjectRun
  stillActive?: () => boolean | Promise<boolean>
  recoveredEnd?: boolean
  verifyEnd?: () => Promise<boolean>
}

export function checkoutRunHandle(context: {
  scope: ProjectScope
  checkout: TaskCheckout
  streamId: string
  options: CaptureOptions
  lease: Awaited<ReturnType<typeof acquireCheckoutLease>>
  filter: ProjectScope & { _id: string; sessionId: string; captureToken: string }
  baseline?: ProjectSnapshot
  repositoryCaptures?: RepositoryCheckpoint[]
  capture: typeof captureProjectSnapshot
}) {
  const {
    scope,
    checkout,
    streamId,
    options,
    lease,
    filter,
    baseline,
    repositoryCaptures,
    capture,
  } = context
  const { _id, sessionId } = filter
  let nativeSessionId = options.nativeSessionId
  let nativeBound = Boolean(options.native)
  let bindingWrites = Promise.resolve()

  return {
    async beforePrompt(session?: string) {
      await lease.assertHeld()
      if (session) {
        nativeSessionId = session
        await projectRuns().updateOne(filter, {
          $set: { nativeSessionId: session, updatedAt: new Date() },
        })
      }
    },
    observeRuntime(snapshot: SessionExecutionState) {
      if (nativeBound || snapshot.execution?.state !== 'active') return
      const native = nativeProjectExecution(nativeSessionId, snapshot)

      if (!native) return
      nativeBound = true
      bindingWrites = bindingWrites
        .then(async () => {
          await projectRuns().updateOne(filter, {
            $set: {
              nativeExecution: native,
              nativeKey: nativeProjectRunKey(scope, checkout, native),
              updatedAt: new Date(),
            },
          })
        })
        .catch((error) =>
          logError('agent.project_checkpoint.native_identity_failed', error, {
            session_id: sessionId,
            stream_id: streamId,
          }),
        )
    },
    async finished(result: { unsent?: true }) {
      await bindingWrites
      if (result.unsent) {
        try {
          await projectRuns().updateOne(filter, {
            $set: {
              state: 'unavailable',
              reason: 'not_sent',
              updatedAt: new Date(),
              ...(repositoryCaptures
                ? {
                    repositories: repositoryCaptures.map((repo) => ({
                      ...repo,
                      state: 'unavailable' as const,
                      reason: 'not_sent',
                    })),
                  }
                : {}),
            },
          })
        } finally {
          await lease.release()
        }

        return
      }
      if (!baseline && !repositoryCaptures?.some((repo) => repo.baseline)) {
        await lease.release()

        return
      }
      // Chat completion does not depend on snapshot success. The checkout stays
      // leased until the detached settlement has either captured or failed.
      try {
        await lease.assertHeld()
        await lease.settling()
        const held = await projectRuns().updateOne(filter, {
          $set: {
            state: 'capturing',
            updatedAt: new Date(),
            endKind: options.recoveredEnd ? 'recovered_observed' : 'observed',
          },
        })

        if (!held.matchedCount) {
          await lease.release()

          return
        }
      } catch (error) {
        await lease.unknown().catch(() => {})
        throw error
      }
      void trackAgentProducer(async () => {
        let retainLease = false

        try {
          await lease.assertHeld()
          if (options.verifyEnd && !(await options.verifyEnd())) {
            retainLease = true
            await projectRuns().updateOne(filter, {
              $set: { state: 'pending', reason: 'native_end_unconfirmed', updatedAt: new Date() },
            })

            return
          }
          if (repositoryCaptures) {
            const settled = await Promise.all(
              repositoryCaptures.map(async (repo): Promise<RepositoryCheckpoint> => {
                if (!repo.baseline) return repo
                const target = checkout.repositories?.find(
                  (row) => row.relativePath === repo.relativePath,
                )

                try {
                  if (!target) throw new Error('Stored repository missing')
                  await lease.assertHeld()
                  const end = await capture(
                    scope,
                    checkout.computer,
                    target.path,
                    checkpointRef(_id, 'end'),
                  )

                  return { ...repo, state: 'ready', end }
                } catch {
                  return { ...repo, state: 'failed', reason: 'end_failed' }
                }
              }),
            )

            if (options.verifyEnd && !(await options.verifyEnd())) {
              retainLease = true
              await projectRuns().updateOne(filter, {
                $set: {
                  state: 'unavailable',
                  reason: 'runtime_end_changed',
                  updatedAt: new Date(),
                },
              })

              return
            }
            const ready = settled.filter((repo) => repo.state === 'ready').length

            await projectRuns().updateOne(filter, {
              $set: {
                state: ready === settled.length ? 'ready' : ready ? 'partial' : 'failed',
                repositories: settled,
                updatedAt: new Date(),
                ...(ready !== settled.length ? { reason: 'repository_checkpoint_failed' } : {}),
              },
              ...(ready === settled.length ? { $unset: { reason: '' } } : {}),
            })

            return
          }
          const end = await capture(
            scope,
            checkout.computer,
            checkout.path,
            checkpointRef(_id, 'end'),
          )

          if (options.verifyEnd && !(await options.verifyEnd())) {
            retainLease = true
            await projectRuns().updateOne(filter, {
              $set: { state: 'unavailable', reason: 'runtime_end_changed', updatedAt: new Date() },
            })

            return
          }
          await projectRuns().updateOne(filter, {
            $set: { state: 'ready', end, updatedAt: new Date() },
            $unset: { reason: '' },
          })
        } catch (error) {
          await projectRuns().updateOne(filter, {
            $set: { state: 'failed', reason: 'end_failed', updatedAt: new Date() },
          })
          logError('agent.project_checkpoint.end_failed', error, {
            session_id: sessionId,
            stream_id: streamId,
          })
        } finally {
          if (retainLease) await lease.unknown()
          else await lease.release()
        }
      }).catch((error) =>
        logError('agent.project_checkpoint.settlement_failed', error, {
          session_id: sessionId,
          stream_id: streamId,
        }),
      )
    },
    async interrupted() {
      await bindingWrites
      try {
        await projectRuns().updateOne(
          { ...filter, state: { $in: ['awaiting_end', 'capturing'] } },
          {
            $set: {
              state: 'pending',
              reason: 'native_unconfirmed',
              updatedAt: new Date(),
              ...(repositoryCaptures
                ? {
                    repositories: repositoryCaptures.map((repo) =>
                      repo.baseline
                        ? { ...repo, state: 'pending' as const, reason: 'native_unconfirmed' }
                        : repo,
                    ),
                  }
                : {}),
            },
          },
        )
      } finally {
        await lease.unknown()
      }
    },
  }
}
