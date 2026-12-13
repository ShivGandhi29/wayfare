import { v4 as uuid } from 'uuid'

import { getDb } from '@/db/database'

import type { AiCapability, AiProviderId } from './types'

export type UsageLogEntry = {
  provider: AiProviderId
  capability: AiCapability
  model: string
  inputTokens: number
  outputTokens: number
  estimatedCostUsd: number
  status: 'ok' | 'error'
}

/** Device-local only -- see ai_usage_log's comment in src/db/schema.ts. Nothing calls this yet; Phase 6's capabilities will, after each call. */
export async function recordUsage(entry: UsageLogEntry): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO ai_usage_log (id, provider, capability, model, input_tokens, output_tokens, estimated_cost_usd, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    uuid(),
    entry.provider,
    entry.capability,
    entry.model,
    entry.inputTokens,
    entry.outputTokens,
    entry.estimatedCostUsd,
    entry.status,
    new Date().toISOString()
  )
}

export type UsageSummaryRow = {
  provider: string
  capability: string
  month: string
  calls: number
  input_tokens: number
  output_tokens: number
  estimated_cost_usd: number
}

/** Grouped by provider, capability and calendar month -- what the usage screen renders. Empty until Phase 6 starts calling recordUsage. */
export async function getUsageSummary(): Promise<UsageSummaryRow[]> {
  const db = await getDb()
  return db.getAllAsync<UsageSummaryRow>(
    `SELECT provider, capability, substr(created_at, 1, 7) as month,
            COUNT(*) as calls, SUM(input_tokens) as input_tokens, SUM(output_tokens) as output_tokens,
            SUM(estimated_cost_usd) as estimated_cost_usd
     FROM ai_usage_log
     GROUP BY provider, capability, month
     ORDER BY month DESC, provider ASC, capability ASC`
  )
}
