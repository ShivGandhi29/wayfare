import type { AuditFlag } from './capabilities/audit-trip'
import type { DayItemSuggestion } from './capabilities/draft-day'
import type { GeneratedTrip } from './capabilities/generate-trip'

/**
 * The provider boundary (docs/ai-layer.md). Nothing outside src/ai/ should
 * import a provider SDK or know which provider is active -- everything else
 * talks to AiProvider.
 *
 * The remaining draft types (everything but TripFlag/DraftDayInput/
 * DayItemDraft) are still Phase 5's loose placeholders -- Phase 6 is being
 * built one capability at a time, and each one's real shape, backed by its
 * own Zod schema under src/ai/capabilities/, replaces its placeholder here
 * as it's built rather than all at once.
 */
export type AiProviderId = 'claude' | 'openai' | 'gemini'

export type AiCapability =
  | 'auditTrip'
  | 'draftDay'
  | 'parseBooking'
  | 'enrichPlace'
  | 'draftChecklist'
  | 'askTrip'
  | 'generateTrip'

export type TripContext = { tripId: string }
export type TripFlag = AuditFlag
export type DraftDayInput = { tripId: string; dayId: string; constraints?: string }
export type DayItemDraft = DayItemSuggestion
export type ImageRef = { uri: string }
export type BookingDraft = Record<string, unknown>
export type PlaceDraft = Record<string, unknown>
export type ChecklistDraft = Record<string, unknown>

export interface AiProvider {
  readonly id: AiProviderId | 'none'
  readonly available: boolean
  supports(capability: AiCapability): boolean

  auditTrip(ctx: TripContext): Promise<TripFlag[]>
  draftDay(input: DraftDayInput): Promise<DayItemDraft[]>
  parseBooking(input: { text?: string; image?: ImageRef }): Promise<BookingDraft>
  enrichPlace(input: { name: string; destination: string }): Promise<PlaceDraft>
  draftChecklist(ctx: TripContext): Promise<ChecklistDraft[]>
  askTrip(input: { question: string; ctx: TripContext }, onDelta: (s: string) => void): Promise<string>
  generateTrip(input: { description: string }): Promise<GeneratedTrip>
}

export type KeyVerification = { ok: true } | { ok: false; reason: 'invalid' | 'no-billing' | 'network'; message: string }
