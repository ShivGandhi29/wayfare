/**
 * Per-million-token USD rates, confirmed live (not recalled) at the time
 * each model was wired up. Only put a rate here once it's actually been
 * checked against that provider's current pricing page -- an unconfirmed
 * guess here is worse than the honest "unknown" the usage screen already
 * shows for a model with no entry (ai_usage_log.estimated_cost_usd stays at
 * its 0 default rather than a fabricated figure).
 */
const RATES_PER_MTOK: Partial<Record<string, { input: number; output: number }>> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const rate = RATES_PER_MTOK[model]
  if (!rate) return 0
  return (inputTokens / 1_000_000) * rate.input + (outputTokens / 1_000_000) * rate.output
}
