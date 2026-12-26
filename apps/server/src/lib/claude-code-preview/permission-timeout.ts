// An older runtime ends a quiet turn after three minutes, even while a person
// decides. Two minutes keep the decision inside that envelope, so a missed
// approval fails closed and returns control to the model instead of surfacing
// the misleading "Timed out waiting for agent backend" transport error first.
// A runtime that keeps such a turn alive says how long it will wait.
export const OPENAB_PERMISSION_DECISION_TIMEOUT_MS = 2 * 60_000
