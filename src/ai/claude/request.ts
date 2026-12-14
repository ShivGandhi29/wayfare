import { Platform } from 'react-native'
import type { z } from 'zod'

import { recordUsage } from '../usage-log'
import { CapabilityError, classifyCapabilityHttpError } from '../capability-error'
import { toProviderJsonSchema } from '../json-schema'
import { estimateCostUsd } from '../pricing'
import type { AiCapability } from '../types'

/**
 * Cheapest current Claude model ($0.10 / $0.50 per MTok vs $4 / $20 for
 * Opus 5.5). Haiku 5.5 has no server-side refusal fallback, unlike
 * Opus/Sonnet/Fable 5.x, so the `fallbacks` param and its beta header are
 * omitted below rather than sent and ignored (or rejected).
 */
const MODEL = 'claude-haiku-5-5'

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'server_tool_use'; [key: string]: unknown }
  | { type: 'web_search_tool_result'; [key: string]: unknown }
  | { type: string; [key: string]: unknown }

type MessagesResponse = {
  stop_reason: string
  content: ContentBlock[]
  usage: { input_tokens: number; output_tokens: number }
}

type StructuredRequestInput<T extends z.ZodType> = {
  apiKey: string
  capability: AiCapability
  systemPrompt: string
  /** The trip serialization -- sits behind its own cache breakpoint, same as docs/ai-layer.md's caching note. */
  cachedContext: string
  userMessage: string
  schema: T
  enableWebSearch?: boolean
  maxTokens?: number
}

/**
 * Shared structured-output call for every Claude capability (only auditTrip
 * uses it so far -- Phase 6 plan). Raw fetch, not @anthropic-ai/sdk -- see
 * claude/index.ts's verifyClaudeKey comment for why. Wire shapes
 * (output_config.format, web_search_20260318, anthropic-version) were
 * confirmed live against platform.claude.com's current docs, not recalled.
 */
export async function runClaudeStructuredRequest<T extends z.ZodType>(
  input: StructuredRequestInput<T>
): Promise<{ data: z.infer<T>; usage: { inputTokens: number; outputTokens: number } }> {
  const body: Record<string, unknown> = {
    model: MODEL,
    max_tokens: input.maxTokens ?? 8000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: toProviderJsonSchema(input.schema) } },
    system: [
      { type: 'text', text: input.systemPrompt },
      { type: 'text', text: input.cachedContext, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: input.userMessage }],
  }
  if (input.enableWebSearch) {
    body.tools = [{ type: 'web_search_20260318', name: 'web_search', allowed_callers: ['direct'], max_uses: 5 }]
  }

  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': input.apiKey,
        'anthropic-version': '2026-10-21',
        ...(Platform.OS === 'web' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CapabilityError('network', 'Could not reach Anthropic. Check your connection.')
  }

  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'Anthropic')
  }

  const parsed = (await res.json()) as MessagesResponse

  if (parsed.stop_reason === 'refusal') {
    throw new CapabilityError('refusal', 'Claude declined to answer this one.')
  }

  // A search turn can return server_tool_use/web_search_tool_result blocks
  // before the final text -- the JSON answer is always the last text block,
  // never content[0].
  const textBlocks = parsed.content.filter((block): block is { type: 'text'; text: string } => block.type === 'text')
  const lastText = textBlocks[textBlocks.length - 1]?.text

  await recordUsage({
    provider: 'claude',
    capability: input.capability,
    model: MODEL,
    inputTokens: parsed.usage?.input_tokens ?? 0,
    outputTokens: parsed.usage?.output_tokens ?? 0,
    estimatedCostUsd: estimateCostUsd(MODEL, parsed.usage?.input_tokens ?? 0, parsed.usage?.output_tokens ?? 0),
    status: lastText ? 'ok' : 'error',
  })

  if (!lastText) {
    throw new CapabilityError('schema', 'Claude returned no answer to parse.')
  }

  let json: unknown
  try {
    json = JSON.parse(lastText)
  } catch {
    throw new CapabilityError('schema', 'Claude returned something that was not valid JSON.')
  }

  const result = input.schema.safeParse(json)
  if (!result.success) {
    throw new CapabilityError('schema', `Claude's answer didn't match the expected shape: ${result.error.message}`)
  }

  return {
    data: result.data,
    usage: { inputTokens: parsed.usage?.input_tokens ?? 0, outputTokens: parsed.usage?.output_tokens ?? 0 },
  }
}

type TextRequestInput = {
  apiKey: string
  capability: AiCapability
  systemPrompt: string
  cachedContext: string
  userMessage: string
}

/**
 * Plain-text sibling of runClaudeStructuredRequest, for askTrip -- no
 * output_config.format, since the answer is prose, not JSON. Not
 * streamed: see askTrip's own comment in claude/index.ts for why.
 */
export async function runClaudeTextRequest(input: TextRequestInput): Promise<string> {
  const body = {
    model: MODEL,
    max_tokens: 2000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low' },
    system: [
      { type: 'text', text: input.systemPrompt },
      { type: 'text', text: input.cachedContext, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: input.userMessage }],
  }

  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': input.apiKey,
        'anthropic-version': '2026-10-21',
        ...(Platform.OS === 'web' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CapabilityError('network', 'Could not reach Anthropic. Check your connection.')
  }

  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'Anthropic')
  }

  const parsed = (await res.json()) as MessagesResponse

  if (parsed.stop_reason === 'refusal') {
    throw new CapabilityError('refusal', 'Claude declined to answer this one.')
  }

  const textBlocks = parsed.content.filter((block): block is { type: 'text'; text: string } => block.type === 'text')
  const text = textBlocks.map((b) => b.text).join('')

  await recordUsage({
    provider: 'claude',
    capability: input.capability,
    model: MODEL,
    inputTokens: parsed.usage?.input_tokens ?? 0,
    outputTokens: parsed.usage?.output_tokens ?? 0,
    estimatedCostUsd: estimateCostUsd(MODEL, parsed.usage?.input_tokens ?? 0, parsed.usage?.output_tokens ?? 0),
    status: text ? 'ok' : 'error',
  })

  if (!text) {
    throw new CapabilityError('schema', 'Claude returned no answer.')
  }

  return text
}
