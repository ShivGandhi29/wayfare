/**
 * An AbortSignal that fires after `ms`. Built manually with AbortController
 * rather than the newer AbortSignal.timeout() so it doesn't depend on
 * Hermes having that specific static method -- AbortController itself is
 * long-supported everywhere React Native's fetch is.
 *
 * Every Supabase query in this app should still be wrapped with one of
 * these -- plain fetch has no default timeout, and for an ordinary slow
 * response (server load, a slow mobile network) this correctly turns an
 * open-ended wait into a recoverable error.
 *
 * It is NOT a complete fix for every kind of hang, and that gap is worth
 * knowing about rather than assuming away: testing this against the
 * Android emulator surfaced a connection that stalled below the
 * application layer entirely (confirmed with a raw `nc` connection from
 * inside the emulator, which hung with zero response -- no SYN-ACK, no
 * RST, nothing) and the AbortController here did not unstick it, even
 * though the timer fired on schedule. React Native's `fetch`-abort wiring
 * on Android does not reliably reach down and cancel a socket that's
 * stuck at that depth; it reliably cancels a request that's merely slow.
 * This was intermittent and not reproduced on web in the same session, so
 * it reads as an emulator NAT/virtual-NIC flakiness under heavy rapid
 * testing, not a deterministic bug in this app's code -- but if a
 * "spinner never resolves and never errors" report comes back after this
 * comment was written, don't assume the timeout already covers it.
 */
export function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}
