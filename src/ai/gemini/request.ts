import type { z } from 'zod'

import { recordUsage } from '../usage-log'
import { CapabilityError, classifyCapabilityHttpError } from '../capability-error'
import { toProviderJsonSchema } from '../json-schema'
import { estimateCostUsd } from '../pricing'
import type { AiCapability } from '../types'

/**
 * Cheapest current Gemini model that still works, confirmed live:
 * - gemini-4-hydrogen 429'd ("exceeded your current quota") on a fresh,
 *   zero-usage free-tier key -- looks gated to paid accounts.
 * - gemini-2.5-flash-lite (the actual cheapest on the pricing page) 404s
 *   with "no longer available to new users".
 * - gemini-3.1-flash-lite ($0.25 / $1.50 per MTok) returned a real 200
 *   with correctly-shaped structured JSON output on this key -- confirmed
 *   live, not assumed. Cheaper than gemini-3.8-flash ($0.75 / $3.75) and
 *   gemini-3.5-flash-lite ($0.30 / $2.50), both of which also work.
 * Structured output + search together is a Preview feature on Gemini 4/3
 * series models (confirmed live against the current Gemini docs).
 */
const MODEL = 'gemini-3.1-flash-lite'

type GenerateContentResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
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
 * Shared structured-output call for every Gemini capability. Raw fetch, not
 * @google/genai -- see gemini/index.ts's verifyGeminiKey comment. The
 * generationConfig.responseFormat.text shape below is the literal REST
 * example from Google's current docs; their SDK snippets instead show
 * response_mime_type/response_json_schema as flat generationConfig fields,
 * so this is worth re-checking against a live response if it ever 400s.
 */
async function callGemini(apiKey: string, body: Record<string, unknown>): Promise<Response> {
  try {
    return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CapabilityError('network', 'Could not reach Gemini. Check your connection.')
  }
}

export async function runGeminiStructuredRequest<T extends z.ZodType>(
  input: StructuredRequestInput<T>
): Promise<{ data: z.infer<T>; usage: { inputTokens: number; outputTokens: number } }> {
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: input.userMessage }] }],
    systemInstruction: { parts: [{ text: `${input.systemPrompt}\n\n${input.cachedContext}` }] },
    generationConfig: {
      responseFormat: {
        text: { mimeType: 'APPLICATION_JSON', schema: toProviderJsonSchema(input.schema) },
      },
    },
  }
  if (input.enableWebSearch) {
    body.tools = [{ google_search: {} }]
  }

  let res = await callGemini(input.apiKey, body)

  // Google Search grounding appears to need billing enabled even within the
  // "free" tier -- confirmed live by isolating the request: the exact same
  // call with `tools` removed succeeds on a fresh, zero-usage free key, while
  // the version with `google_search` 429s with RESOURCE_EXHAUSTED every time.
  // Rather than fail the whole capability over a tool most free-tier users
  // won't have, retry once without search so the rest of the audit still runs.
  if (res.status === 429 && input.enableWebSearch) {
    const { tools: _unused, ...bodyWithoutSearch } = body
    res = await callGemini(input.apiKey, bodyWithoutSearch)
  }

  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'Gemini')
  }

  const parsed = (await res.json()) as GenerateContentResponse
  const candidate = parsed.candidates?.[0]
  const inputTokens = parsed.usageMetadata?.promptTokenCount ?? 0
  const outputTokens = parsed.usageMetadata?.candidatesTokenCount ?? 0

  if (candidate?.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
    throw new CapabilityError('refusal', `Gemini declined to answer this one (${candidate.finishReason}).`)
  }

  const text = candidate?.content?.parts?.[0]?.text

  await recordUsage({
    provider: 'gemini',
    capability: input.capability,
    model: MODEL,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd(MODEL, inputTokens, outputTokens),
    status: text ? 'ok' : 'error',
  })

  if (!text) {
    throw new CapabilityError('schema', 'Gemini returned no answer to parse.')
  }

  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new CapabilityError('schema', 'Gemini returned something that was not valid JSON.')
  }

  const result = input.schema.safeParse(json)
  if (!result.success) {
    throw new CapabilityError('schema', `Gemini's answer didn't match the expected shape: ${result.error.message}`)
  }

  return { data: result.data, usage: { inputTokens, outputTokens } }
}

type TextRequestInput = {
  apiKey: string
  capability: AiCapability
  systemPrompt: string
  cachedContext: string
  userMessage: string
}

/** Plain-text sibling of runGeminiStructuredRequest, for askTrip -- no responseFormat, since the answer is prose. */
export async function runGeminiTextRequest(input: TextRequestInput): Promise<string> {
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: input.userMessage }] }],
    systemInstruction: { parts: [{ text: `${input.systemPrompt}\n\n${input.cachedContext}` }] },
  }

  const res = await callGemini(input.apiKey, body)
  if (!res.ok) {
    throw await classifyCapabilityHttpError(res, 'Gemini')
  }

  const parsed = (await res.json()) as GenerateContentResponse
  const candidate = parsed.candidates?.[0]
  const inputTokens = parsed.usageMetadata?.promptTokenCount ?? 0
  const outputTokens = parsed.usageMetadata?.candidatesTokenCount ?? 0

  if (candidate?.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
    throw new CapabilityError('refusal', `Gemini declined to answer this one (${candidate.finishReason}).`)
  }

  const text = candidate?.content?.parts?.[0]?.text

  await recordUsage({
    provider: 'gemini',
    capability: input.capability,
    model: MODEL,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd(MODEL, inputTokens, outputTokens),
    status: text ? 'ok' : 'error',
  })

  if (!text) {
    throw new CapabilityError('schema', 'Gemini returned no answer.')
  }

  return text
}
