import { v4 as uuid } from 'uuid'

import { isPreviewMode } from '@/lib/preview-mode'
import { supabase } from '@/lib/supabase'
import { timeoutSignal } from '@/lib/timeout-signal'

import { getDb } from './database'

const FLUSH_TIMEOUT_MS = 10000

/**
 * Postgres SQLSTATEs that will never succeed on retry because they depend
 * on the payload/row itself, not on network or server conditions -- RLS
 * rejection, a FK pointing at a row that doesn't exist, a bad literal, etc.
 * Everything else (timeouts, aborts, connection errors, 5xx) is treated as
 * transient and keeps the existing stop-and-retry-later behavior, since
 * those really can succeed if tried again.
 */
const PERMANENT_ERROR_CODES = new Set([
  '42501', // insufficient_privilege (RLS policy rejection)
  '23502', // not_null_violation
  '23503', // foreign_key_violation
  '23505', // unique_violation
  '23514', // check_violation
  '22P02', // invalid_text_representation
  '22007', // invalid_datetime_format
  '42703', // undefined_column
  '42P01', // undefined_table
])

function isPermanentError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && PERMANENT_ERROR_CODES.has(String((e as { code: unknown }).code))
}

export type MutationOp = 'insert' | 'update' | 'delete'

type QueuedMutation = {
  id: string
  table_name: string
  op: MutationOp
  row_id: string
  payload: string
  created_at: string
}

/**
 * Appends one row to the shared, table-agnostic queue. Every local write
 * calls this right after writing its own local mirror table, never before
 * -- the local write is what makes the change visible immediately, this is
 * just what gets it to Supabase eventually.
 *
 * A no-op in preview mode: there's no real session and nothing for these
 * rows to ever flush against, so queuing them would just grow the table
 * forever and show a permanently-stuck "Syncing" indicator for something
 * that was never going to sync. See src/lib/preview-mode.ts.
 */
export async function enqueueMutation(
  tableName: string,
  op: MutationOp,
  rowId: string,
  payload: Record<string, unknown>
) {
  if (isPreviewMode()) return

  const db = await getDb()
  await db.runAsync(
    'INSERT INTO mutation_queue (id, table_name, op, row_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    uuid(),
    tableName,
    op,
    rowId,
    JSON.stringify(payload),
    new Date().toISOString()
  )
}

export async function getPendingMutationCount(): Promise<number> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM mutation_queue')
  return row?.count ?? 0
}

let flushing = false

/**
 * Walks the queue in order, oldest first, and replays each row against
 * Supabase. A failure (offline, a rejected write) stops the walk right
 * there to preserve order -- everything from that row on stays queued for
 * the next trigger: reconnect, app foreground, or the next new mutation.
 *
 * Upsert rather than plain insert for 'insert', deliberately: a row can be
 * replayed more than once if the app dies between the Supabase call
 * succeeding and the local DELETE below running, and upsert makes that
 * safe since every row carries its own client-generated id. 'update' uses
 * a real UPDATE instead -- an upsert there would try to INSERT whatever
 * columns happen to be in the payload, and a partial payload like "just the
 * two date fields that changed" is missing every other NOT NULL column on
 * the table, which fails even though the row already exists and only an
 * UPDATE was ever needed.
 */
export async function flushMutationQueue(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    const db = await getDb()
    for (;;) {
      const next = await db.getFirstAsync<QueuedMutation>(
        'SELECT * FROM mutation_queue ORDER BY created_at ASC LIMIT 1'
      )
      if (!next) break

      try {
        const payload = JSON.parse(next.payload)
        const query =
          next.op === 'delete'
            ? supabase.from(next.table_name).delete().eq('id', next.row_id)
            : next.op === 'update'
              ? supabase.from(next.table_name).update(payload).eq('id', next.row_id)
              : supabase.from(next.table_name).upsert(payload, { onConflict: 'id' })

        const { error } = await query.abortSignal(timeoutSignal(FLUSH_TIMEOUT_MS))
        if (error) throw error
      } catch (e) {
        if (isPermanentError(e)) {
          // Retrying buys nothing here -- the same payload against the same
          // row will fail the same way forever, so leaving it queued would
          // block every other mutation behind it indefinitely instead. Drop
          // it and keep walking the rest of the queue in order.
          // console.warn, not .error: this is handled, not a crash -- using
          // .error would pop Expo's intrusive red-box overlay on every
          // dropped row, which is exactly the "on repeat" problem this is
          // meant to avoid when a whole trip's worth of mutations are stuck
          // behind the same permanent failure.
          console.warn(
            `flushMutationQueue: ${next.table_name} ${next.op} on ${next.row_id} failed permanently, dropping:`,
            e instanceof Error ? e.message : e
          )
          await db.runAsync('DELETE FROM mutation_queue WHERE id = ?', next.id)
          continue
        }

        console.warn(
          `flushMutationQueue: ${next.table_name} ${next.op} on ${next.row_id} failed, stopping to preserve order:`,
          e instanceof Error ? e.message : e
        )
        return
      }

      await db.runAsync('DELETE FROM mutation_queue WHERE id = ?', next.id)
    }
  } finally {
    flushing = false
  }
}
