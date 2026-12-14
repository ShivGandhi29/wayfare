import type { z } from 'zod'

import { recordUsage } from '../usage-log'
import { CapabilityError, classifyCapabilityHttpError } from '../capability-error'
import { toProviderJsonSchema } from '../json-schema'
import { estimateCostUsd } from '../pricing'
import type { AiCapability } from '../types'

/**
 * Cheapest current model, not the flagship -- confirmed live against
 * OpenAI's pricing page ($0.10 / $0.50 per MTok, vs $8 / $40 for
 * gpt-6.3-astra). The structured-outputs guide only confirms per-model
 * support down to "gpt-4o-mini and later", not gpt-6-luna specifically,
 * but it's a newer model in the same generation as gpt-6.3-astra (which
 * the guide does name), so it should carry the same support. Unverified
 * live (no real OpenAI key in this session, since OpenAI needs billing
 * set up before a key works at all) -- check this first if a capability
 * call ever 400s on `text.format`.
 */
const MODEL = 'gpt-6-luna'

type ResponseContentItem =
  | { type: 'output_text'; text: string }
  | { type: 'refusal'; refusal: string }
  | { type: string; [key: string]: unknown }

type ResponseOutputItem =
  | { type: 'message'; content: ResponseContentItem[] }
  | { type: 'web_search_call'; [key: string]: unknown }
  | { type: string; [key: string]: unknown }

type ResponsesApiResponse = {
  status: string
  output: ResponseOutputItem[]
  usage?: { input_tokens: number; output_tokens: number }
}

type StructuredRequestInput<T extends z.ZodType> = {
  apiKey: string
  capability: AiCapability
  systemPrompt: string
  cachedContext: string
  userMessage: string
  schema: T
  enableWebSearch?: boolean
}

/**
 * Shared structured-output call for every OpenAI capability. Raw fetch, not
 * the `openai` package -- see openai/index.ts's verifyOpenAiKey comment.
 * Uses the Responses API (not Chat Completions): confirmed live that it's
 * the endpoint OpenAI's own current docs recommend for combining structured
 * output with the built-in web search tool, which Chat Completions doesn't
 * support together.
 */
export async function runOpenAiStructuredRequest<T extends z.ZodType>(
  input: StructuredRequestInput<T>
): Promise<{ data: z.infer<T>; usage: { inputTokens: number; outputTokens: number } }> {
  const body: Record<string, unknown> = {
    model: MODEL,
    input: [
      { role: 'system', content: `${input.systemPrompt}\n\n${input.cachedContext}` },
      { role: 'user', content: input.userMessage },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: input.capability,
        strict: true,
        schema: toProviderJsonSchema(input.schema),
      },
    },
  }
  if (input.enableWebSearch) {
    body.tools = [{ type: 'web_search', search_context_size: 'medium' }]
  }

  let res: Response
  try {
    res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${input.apiKey}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CapabilityError('network', 'Could not reach OpenAI. Check your connection.')
  }

  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'OpenAI')
  }

  const parsed = (await res.json()) as ResponsesApiResponse

  const message = parsed.output.find((item): item is { type: 'message'; content: ResponseContentItem[] } => item.type === 'message')
  const refusal = message?.content.find((c): c is { type: 'refusal'; refusal: string } => c.type === 'refusal')
  if (refusal) {
    throw new CapabilityError('refusal', refusal.refusal || 'OpenAI declined to answer this one.')
  }

  const outputText = message?.content.find((c): c is { type: 'output_text'; text: string } => c.type === 'output_text')?.text

  await recordUsage({
    provider: 'openai',
    capability: input.capability,
    model: MODEL,
    inputTokens: parsed.usage?.input_tokens ?? 0,
    outputTokens: parsed.usage?.output_tokens ?? 0,
    estimatedCostUsd: estimateCostUsd(MODEL, parsed.usage?.input_tokens ?? 0, parsed.usage?.output_tokens ?? 0),
    status: outputText ? 'ok' : 'error',
  })

  if (!outputText) {
    throw new CapabilityError('schema', 'OpenAI returned no answer to parse.')
  }

  let json: unknown
  try {
    json = JSON.parse(outputText)
  } catch {
    throw new CapabilityError('schema', 'OpenAI returned something that was not valid JSON.')
  }

  const result = input.schema.safeParse(json)
  if (!result.success) {
    throw new CapabilityError('schema', `OpenAI's answer didn't match the expected shape: ${result.error.message}`)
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

/** Plain-text sibling of runOpenAiStructuredRequest, for askTrip -- no text.format, since the answer is prose. */
export async function runOpenAiTextRequest(input: TextRequestInput): Promise<string> {
  const body = {
    model: MODEL,
    input: [
      { role: 'system', content: `${input.systemPrompt}\n\n${input.cachedContext}` },
      { role: 'user', content: input.userMessage },
    ],
  }

  let res: Response
  try {
    res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${input.apiKey}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CapabilityError('network', 'Could not reach OpenAI. Check your connection.')
  }

  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'OpenAI')
  }

  const parsed = (await res.json()) as ResponsesApiResponse

  const message = parsed.output.find((item): item is { type: 'message'; content: ResponseContentItem[] } => item.type === 'message')
  const refusal = message?.content.find((c): c is { type: 'refusal'; refusal: string } => c.type === 'refusal')
  if (refusal) {
    throw new CapabilityError('refusal', refusal.refusal || 'OpenAI declined to answer this one.')
  }

  const outputText = message?.content.find((c): c is { type: 'output_text'; text: string } => c.type === 'output_text')?.text

  await recordUsage({
    provider: 'openai',
    capability: input.capability,
    model: MODEL,
    inputTokens: parsed.usage?.input_tokens ?? 0,
    outputTokens: parsed.usage?.output_tokens ?? 0,
    estimatedCostUsd: estimateCostUsd(MODEL, parsed.usage?.input_tokens ?? 0, parsed.usage?.output_tokens ?? 0),
    status: outputText ? 'ok' : 'error',
  })

  if (!outputText) {
    throw new CapabilityError('schema', 'OpenAI returned no answer.')
  }

  return outputText
}
