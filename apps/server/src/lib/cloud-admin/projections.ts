import type { Service } from './contract'
import type { Computer, FleetSummary } from './fleet-types'

export type {
  AllocationIssue,
  CleanupState,
  Computer,
  ComputerActions,
  ComputerCleanup,
  ComputerDeadlines,
  ComputerIncident,
  ComputerInterval,
  ComputerLease,
  FleetSummary,
  Freshness,
  IntervalSettlement,
  ObservedState,
  PendingConfirmation,
  PendingKind,
  RetentionState,
  StateAlignment,
} from './fleet-types'

export type Controls = {
  revision: number
  stops: Partial<Record<Service, string>>
  until?: string
  limits: { credits: number; seconds: number; custom: boolean }
}
export type Access = {
  environment: 'Fixture' | 'Production' | 'Development'
  owner: string
  stopOnly: boolean
  expires: string
  global: Controls
  team?: Controls
  gates: Record<Service, boolean>
}
export type Organization = { id: string; label: string; members: number; created: string }
export type Person = {
  id: string
  email: string
  role: string
  joined: string
  verified: boolean
  until?: string
  match: boolean
}
export type Funding = {
  periodId: string
  start: string
  end: string
  frozen: boolean
  userId: string
}
export type Unit = 'ai_nano_usd' | 'computer_seconds'
export type BalanceRow = {
  id: string
  periodId: string
  unit: Unit
  revision: number
  included: number
  unlimitedSpent?: number
  unlimited?: boolean
  used: number
  held: number
  available: number
  expired: number
  reversed: number
  refunded: number
  end: string
}
export type Posting = {
  id: string
  at: string
  kind: string
  unit: Unit
  amount: number
  bucketId: string
  source?: string
  operation: string
  userId: string
  corrected: boolean
  sponsored?: boolean
}
export type Reservation = {
  id: string
  operation: string
  unit: Unit
  amount: number
  state: string
  at: string
  deadline: string
  charged?: number
  supplierNanoUsd?: number
  tokens?: number
  userId: string
  generation: number
}
export type CaseRow = {
  ref: string
  teamId?: string
  userId?: string
  kind: string
  state: string
  at: string
  revision: number
  reason?: string
  trigger?: string
  lastSuccess?: string
  supplierUsage?: NonNullable<Computer['supplierUsage']>
  interval?: {
    requested: string
    stopped?: string
    cutoff: string
    customerSeconds?: number
    supplierSeconds?: number
  }
  allocationId?: string
  generation?: number
  operation?: string
  next?: string
  updated?: string
  notices: { kind: string; state: string; at: string }[]
}
export type History = {
  id: string
  at: string
  actor: string
  action: string
  outcome: string
  teamId?: string
  subject?: string
  reason?: string
  caseRef?: string
  before?: string
  after?: string
  code?: string
  independent: boolean
}
export type Detail = {
  team: Organization
  controls: Controls
  members: Person[]
  accountRevision: number
  contactId?: string
  seat?: string
  own: boolean
  legacy: boolean
  suspended: boolean
  usage?: { periodId: string; runs: number; lastRun?: string; tokens: number | null }
  allowanceHistory: Pick<History, 'id' | 'at' | 'action' | 'before' | 'after' | 'caseRef'>[]
  periods: Funding[]
  balances: BalanceRow[]
  postings: Posting[]
  holds: Reservation[]
  timeline: { at: string; kind: string; userId?: string }[]
}
export type Overview = FleetSummary & {
  signups: number
  activeTeams: number
  firstRuns: number
  failed: number
  unsettled: number
  capacity: number
  claimed: number
  unmatched: number
  overdue: number
  openCases: number
  used: number
  supplierNanoUsd: number | null
  tokens: number | null
  retained: number
  trialSeconds: number
  supplierSeconds: number
  lastReport?: string
  trend: { day: string; completed: number; failed: number }[]
}
export type BudgetLine = {
  ceiling: number | null
  reserved: number
  committed: number
  remaining: number | null
}
export type Budget = {
  start: string
  end: string
  ai: BudgetLine
  computer: BudgetLine
  computerUsage?: BudgetLine
  minimum: number
  unusedMinimum: number
  listCost: number
  status: 'unconfigured' | 'outside_window' | 'active' | 'warning' | 'stopped'
}
export type Credential = {
  state: 'unconfigured' | 'queued' | 'confirmed' | 'failed'
  ref?: string
  confirmedAt?: string
  lastUsed?: string
  expires?: string
}
export type WaitlistFunnel = {
  visitors: number
  convertedVisitors: number
  joined: number
  invited: number
  verified: number
  workspaces: number
  trials: number
}
export type WaitlistRow = {
  email: string
  joined: string
  invited?: string
  revoked?: string
  userId?: string
  useCase?: string
  status:
    | 'waiting'
    | 'invited'
    | 'revoked'
    | 'expired'
    | 'verified'
    | 'existing_account'
    | 'ready'
    | 'active'
    | 'suspended'
    | 'review'
  workspace?: { teamId: string; revision: number }
  period?: { start: string; end: string }
  invitationId?: string
  resendUntil?: string
  expires?: string
  verified?: string
  delivery?: string
}
export type DirectoryRow = {
  id: string
  email: string
  created: string
  teamId?: string
  seat?: string
  suspended: boolean
  restricted: boolean
  periodEnd?: string
  lastUsed?: string
  balances: Pick<BalanceRow, 'unit' | 'unlimited' | 'available' | 'held'>[]
}
export type ListPage<T, K extends string> = {
  rows: T[]
  counts: Record<K | 'all', number>
  page: number
  pageSize: number
}
export type Dashboard = Access & {
  pendingApplications: number
  directory?: ListPage<DirectoryRow, 'funded' | 'unfunded' | 'no_team'>
  waitlist?: ListPage<WaitlistRow, 'pending' | 'invited' | 'joined' | 'closed'> & {
    funnel: WaitlistFunnel
    next?: string
    canInvite: boolean
    inviteUntil?: string
    trial: { credits: number; seconds: number; days: number }
  }
  credential: Credential
  budget: Budget
  at: string
  teams: Organization[]
  matchedRef?: string
  overview: Overview
  detail?: Detail
  computers: Computer[]
  cases: CaseRow[]
  nextCase?: { at: string; ref: string }
  audit: History[]
  moreAudit: boolean
  sessions: { ref: string; issued: string; seen: string; expires: string; current: boolean }[]
  codes: number
  caps: {
    credits: number
    seconds: number
    reverse: Record<Unit, number>
    tariff: Record<'input' | 'output' | 'cached', number>
  }
}
