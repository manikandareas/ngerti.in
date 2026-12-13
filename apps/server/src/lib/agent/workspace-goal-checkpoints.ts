import type { EvidenceScope } from './workspace-goal-evidence'

/** Retained, verified source scopes from successful Goal turns. */
export type GoalEvidenceCheckpoint = EvidenceScope

export function checkpointEvidenceIds(checkpoints: readonly GoalEvidenceCheckpoint[]) {
  return [...new Set(checkpoints.flatMap((source) => source.evidenceIds))]
}

/** Do not attribute earlier or peer-published files to the current producer. */
export function currentGoalEvidence(
  source: EvidenceScope,
  checkpoints: readonly GoalEvidenceCheckpoint[],
  contributions: readonly EvidenceScope[],
): EvidenceScope {
  const retained = new Set(checkpointEvidenceIds([...checkpoints, ...contributions]))

  return { ...source, evidenceIds: source.evidenceIds.filter((id) => !retained.has(id)) }
}

export function retainGoalEvidence(
  checkpoints: readonly GoalEvidenceCheckpoint[],
  current: EvidenceScope,
  confirmed: ReadonlySet<string>,
  recheckedPrevious: boolean,
): GoalEvidenceCheckpoint[] {
  const previous = recheckedPrevious
    ? checkpoints.map((source) => ({
        ...source,
        evidenceIds: source.evidenceIds.filter((id) => confirmed.has(id)),
      })).filter((source) => source.evidenceIds.length)
    : [...checkpoints]
  const retained = new Set(checkpointEvidenceIds(previous))
  const evidenceIds = current.evidenceIds.filter((id) => confirmed.has(id) && !retained.has(id))

  return evidenceIds.length ? [...previous, { ...current, evidenceIds }] : previous
}
