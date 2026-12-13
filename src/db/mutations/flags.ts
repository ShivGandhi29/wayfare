import { v4 as uuid } from 'uuid'

import type { AuditFlag } from '@/ai/capabilities/audit-trip'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import { notifyLocalChange } from '../sync-events'

/**
 * Writes one AI-produced flag into the review queue -- never a direct edit
 * to whatever it's about, per docs/ai-layer.md's "nothing writes directly"
 * rule. origin defaults to 'ai' (the column's own schema default) since
 * nothing else calls this yet.
 */
export async function createFlag(tripId: string, flag: AuditFlag): Promise<string> {
  const db = await getDb()
  const id = uuid()
  const now = new Date().toISOString()

  await db.runAsync(
    `INSERT INTO flags (id, trip_id, subject_type, subject_id, severity, title, body, origin, resolved_at, resolved_by, dismissed_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ai', NULL, NULL, NULL, ?, NULL)`,
    id,
    tripId,
    flag.subjectType,
    flag.subjectId,
    flag.severity,
    flag.title,
    flag.body,
    now
  )

  await enqueueMutation('flags', 'insert', id, {
    id,
    trip_id: tripId,
    subject_type: flag.subjectType,
    subject_id: flag.subjectId,
    severity: flag.severity,
    title: flag.title,
    body: flag.body,
    origin: 'ai',
  })

  notifyLocalChange()
  return id
}

/** Marks a flag as handled -- distinct from dismissFlag, which means "not relevant," not "done." */
export async function resolveFlag(id: string, resolvedBy: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  await db.runAsync('UPDATE flags SET resolved_at = ?, resolved_by = ?, updated_at = ? WHERE id = ?', now, resolvedBy, now, id)
  await enqueueMutation('flags', 'update', id, { resolved_at: now, resolved_by: resolvedBy, updated_at: now })
  notifyLocalChange()
}

export async function dismissFlag(id: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  await db.runAsync('UPDATE flags SET dismissed_at = ?, updated_at = ? WHERE id = ?', now, now, id)
  await enqueueMutation('flags', 'update', id, { dismissed_at: now, updated_at: now })
  notifyLocalChange()
}
