import { AiUnavailableError } from './errors'
import type { AiProvider } from './types'

/**
 * The active provider whenever no key is set up, or the chosen one failed
 * verification. The UI checks `available` and hides every AI affordance
 * rather than rendering a greyed-out button -- see docs/ai-layer.md.
 */
export const NullProvider: AiProvider = {
  id: 'none',
  available: false,
  supports: () => false,
  auditTrip: () => {
    throw new AiUnavailableError()
  },
  draftDay: () => {
    throw new AiUnavailableError()
  },
  parseBooking: () => {
    throw new AiUnavailableError()
  },
  enrichPlace: () => {
    throw new AiUnavailableError()
  },
  draftChecklist: () => {
    throw new AiUnavailableError()
  },
  askTrip: () => {
    throw new AiUnavailableError()
  },
  generateTrip: () => {
    throw new AiUnavailableError()
  },
}
