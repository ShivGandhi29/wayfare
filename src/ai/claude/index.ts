import { Platform } from 'react-native'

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
import { runClaudeStructuredRequest, runClaudeTextRequest } from './request'

/**
 * Raw REST, not the @anthropic-ai/sdk package -- its own README states
 * React Native isn't supported, which rules it out for two of Wayfare's
 * three platforms. See the plan file for the full reasoning. `GET
 * /v1/models` is a free metadata call, so verification costs nothing.
 *
 * On web, api.anthropic.com's CORS preflight rejects the request outright
 * (PreflightMissingAllowOriginHeader) unless this header is present --
 * it's the same one the official SDK adds when dangerouslyAllowBrowser is
 * set. Native fetch has no CORS concept, so the header is a no-op there.
 */
export async function verifyClaudeKey(apiKey: string): Promise<KeyVerification> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        ...(Platform.OS === 'web' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
      },
    })
    return classifyVerificationResponse(res)
  } catch {
    return { ok: false, reason: 'network', message: 'Could not reach Anthropic. Check your connection.' }
  }
}

async function auditTrip(apiKey: string, ctx: TripContext): Promise<TripFlag[]> {
  const cachedContext = await serializeTrip(ctx)
  const { data } = await runClaudeStructuredRequest({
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
  const { data } = await runClaudeStructuredRequest({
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

/**
 * Not streamed, despite onDelta in the AiProvider signature -- the Phase 6
 * plan flagged RN fetch's ReadableStream support as needing a live check
 * before committing to SSE, and a single-shot call still gives a fully
 * working capability. onDelta fires once with the complete answer, so a
 * caller written for real streaming still works, just without the
 * token-by-token updates until that check happens.
 */
async function askTrip(apiKey: string, input: { question: string; ctx: TripContext }, onDelta: (s: string) => void): Promise<string> {
  const cachedContext = await serializeTrip(input.ctx)
  const text = await runClaudeTextRequest({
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
  const { data } = await runClaudeStructuredRequest({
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

export function createClaudeProvider(apiKey: string): AiProvider {
  function notImplemented(capability: AiCapability): never {
    throw new AiNotImplementedError(capability)
  }

  return {
    id: 'claude',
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
