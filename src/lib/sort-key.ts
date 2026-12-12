import { generateKeyBetween } from 'fractional-indexing'

/**
 * Every `sort` column in docs/schema.sql (destinations, day_items,
 * checklist_items, ideas) is documented as a fractional index -- this is
 * the one place that generates them, so every table gets the same scheme
 * from the start rather than each mutation inventing its own ordering.
 *
 * `generateKeyBetween` is the general tool (works for inserting between
 * any two siblings, which drag-reorder will need later); this wraps the
 * one case every create-flow needs today, appending to the end of a list.
 */
export function nextSortKey(lastSortKey: string | null): string {
  return generateKeyBetween(lastSortKey, null)
}
