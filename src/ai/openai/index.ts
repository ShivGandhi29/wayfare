import { toDateOnly } from '@/lib/dates'

import { ASK_TRIP_SYSTEM_PROMPT } from '../capabilities/ask-trip'
import { AUDIT_TRIP_SYSTEM_PROMPT, AuditTripOutputSchema } from '../capabilities/audit-trip'
import { buildDraftDayRequest, DRAFT_DAY_SYSTEM_PROMPT, DraftDayOutputSchema, sanitizeDraftDaySuggestions } from '../capabilities/draft-day'
import {
  buildGenerateTripContext,
  buildGenerateTripUserMessage,
  GENERATE_TRIP_SYSTEM_PROMPT,
  GenerateTripOutputSchema,
  type GeneratedTrip,
} from '../capabilities/generate-trip'
import { serializeTrip } from '../context'
import { AiNotImplementedError } from '../errors'
import type { AiCapability, AiProvider, DayItemDraft, DraftDayInput, KeyVerification, TripContext, TripFlag } from '../types'
import { classifyVerificationResponse } from '../verify-key'
import { runOpenAiStructuredRequest, runOpenAiTextRequest } from './request'

/**
 * Raw REST, not the `openai` package -- community reports (OpenAI's own
 * forum) confirm React Native isn't a supported runtime for it either,
 * same reasoning as the Claude adapter. `GET /v1/models` is free.
 */
export async function verifyOpenAiKey(apiKey: string): Promise<KeyVerification> {
  try {
    const res = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    return classifyVerificationResponse(res)
  } catch {
    return { ok: false, reason: 'network', message: 'Could not reach OpenAI. Check your connection.' }
  }
}

async function auditTrip(apiKey: string, ctx: TripContext): Promise<TripFlag[]> {
  const cachedContext = await serializeTrip(ctx)
  const { data } = await runOpenAiStructuredRequest({
    apiKey,
    capability: 'auditTrip',
    systemPrompt: AUDIT_TRIP_SYSTEM_PROMPT,
    cachedContext,
    userMessage: 'Audit this trip and return the flags array (empty if nothing needs attention).',
    schema: AuditTripOutputSchema,
    enableWebSearch: true,
  })
  return data.flags
}

async function draftDay(apiKey: string, input: DraftDayInput): Promise<DayItemDraft[]> {
  const { cachedContext, userMessage, allowedPlaceIds } = await buildDraftDayRequest(input)
  const { data } = await runOpenAiStructuredRequest({
    apiKey,
    capability: 'draftDay',
    systemPrompt: DRAFT_DAY_SYSTEM_PROMPT,
    cachedContext,
    userMessage,
    schema: DraftDayOutputSchema,
    enableWebSearch: false,
  })
  return sanitizeDraftDaySuggestions(data.items, allowedPlaceIds)
}

/** Not streamed -- see claude/index.ts's askTrip comment for why. */
async function askTrip(apiKey: string, input: { question: string; ctx: TripContext }, onDelta: (s: string) => void): Promise<string> {
  const cachedContext = await serializeTrip(input.ctx)
  const text = await runOpenAiTextRequest({
    apiKey,
    capability: 'askTrip',
    systemPrompt: ASK_TRIP_SYSTEM_PROMPT,
    cachedContext,
    userMessage: input.question,
  })
  onDelta(text)
  return text
}

async function generateTrip(apiKey: string, input: { description: string }): Promise<GeneratedTrip> {
  const { data } = await runOpenAiStructuredRequest({
    apiKey,
    capability: 'generateTrip',
    systemPrompt: GENERATE_TRIP_SYSTEM_PROMPT,
    cachedContext: buildGenerateTripContext(toDateOnly(new Date())),
    userMessage: buildGenerateTripUserMessage(input.description),
    schema: GenerateTripOutputSchema,
    enableWebSearch: false,
  })
  return data
}

export function createOpenAiProvider(apiKey: string): AiProvider {
  function notImplemented(capability: AiCapability): never {
    throw new AiNotImplementedError(capability)
  }

  return {
    id: 'openai',
    available: true,
    supports: (capability) =>
      capability === 'auditTrip' || capability === 'draftDay' || capability === 'askTrip' || capability === 'generateTrip',
    auditTrip: (ctx) => auditTrip(apiKey, ctx),
    draftDay: (input) => draftDay(apiKey, input),
    parseBooking: () => notImplemented('parseBooking'),
    enrichPlace: () => notImplemented('enrichPlace'),
    draftChecklist: () => notImplemented('draftChecklist'),
    askTrip: (input, onDelta) => askTrip(apiKey, input, onDelta),
    generateTrip: (input) => generateTrip(apiKey, input),
  }
}
