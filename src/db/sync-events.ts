/**
 * The one piece of glue tying the local-write path (src/db/mutations/) and
 * the remote-apply path (src/db/sync.ts) back to whatever's listening --
 * right now just SyncProvider, which re-reads the pending count and bumps
 * its version counter on every signal. Both paths fire the same event: a
 * screen re-reading the local mirror doesn't need to know whether the row
 * that changed came from this device's own write or another member's.
 */
type Listener = () => void

const listeners = new Set<Listener>()

export function notifyLocalChange() {
  listeners.forEach((listener) => listener())
}

export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
