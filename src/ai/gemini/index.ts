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
import { runGeminiStructuredRequest, runGeminiTextRequest } from './request'

/**
 * Raw REST, not @google/genai -- its React Native/Expo compatibility is
 * unconfirmed either way, and staying off all three official SDKs keeps
 * this one code path instead of a per-provider exception. The key goes in
 * the x-goog-api-key header (Google's current guidance), not a ?key= query
 * param -- keeps it out of URLs and server logs. `GET /v1beta/models` is
 * free.
 */
export async function verifyGeminiKey(apiKey: string): Promise<KeyVerification> {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': apiKey },
    })
    return classifyVerificationResponse(res)
  } catch {
    return { ok: false, reason: 'network', message: 'Could not reach Gemini. Check your connection.' }
  }
}

async function auditTrip(apiKey: string, ctx: TripContext): Promise<TripFlag[]> {
  const cachedContext = await serializeTrip(ctx)
  const { data } = await runGeminiStructuredRequest({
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
  const { data } = await runGeminiStructuredRequest({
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
  const text = await runGeminiTextRequest({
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
  const { data } = await runGeminiStructuredRequest({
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

export function createGeminiProvider(apiKey: string): AiProvider {
  function notImplemented(capability: AiCapability): never {
    throw new AiNotImplementedError(capability)
  }

  return {
    id: 'gemini',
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
