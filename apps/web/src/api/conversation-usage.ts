export type AgentTokenUsageSummary = {
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  /** Cache-WRITE tokens: a subset of inputTokens billed at a premium
   *  (1.25x input). Absent on conversations recorded before cache-write
   *  accounting shipped. */
  cacheWriteTokens?: number
  recordCount: number
  modelCallCount: number
  toolCallCount: number
  providers: AgentTokenUsageProviderTotal[]
  costUsd?: number
  lastRecordedAt?: string
}

export type AgentTokenUsageProviderTotal = {
  provider: string
  modelId: string
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  cacheWriteTokens?: number
  recordCount: number
  costUsd?: number
}
