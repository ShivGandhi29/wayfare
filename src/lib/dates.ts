/**
 * Every date in this app is a plain `YYYY-MM-DD` string -- matching
 * Postgres's `date` columns exactly, with no time or timezone component to
 * get out of sync between a trip's days and whatever clock created them.
 * These two functions are the only place that ever crosses into/out of a
 * JS `Date` (which the native and web date pickers both speak), so the
 * conversion happens in exactly one place.
 */

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function fromDateOnly(value: string): Date {
  // Parsed as UTC midnight, not local midnight -- new Date('2026-12-13')
  // and new Date('2026-12-13T00:00:00') behave differently across
  // timezones, and the UTC form is the one that round-trips correctly
  // through toDateOnly() regardless of the device's local timezone.
  return new Date(`${value}T00:00:00Z`)
}

/** Whole days from today until `date` (UTC calendar days, not 24h periods) -- negative once `date` is in the past. */
export function daysUntil(date: string): number {
  const msPerDay = 24 * 60 * 60 * 1000
  const today = fromDateOnly(toDateOnly(new Date()))
  return Math.round((fromDateOnly(date).getTime() - today.getTime()) / msPerDay)
}

const WEEKDAY_LONG = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' })
const MONTH_LONG = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })

function ordinal(n: number): string {
  const remainder100 = n % 100
  if (remainder100 >= 11 && remainder100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

/** "2026-12-15" -> "Friday 15th December" -- the one place-to-human-readable formatter every screen uses, so a day never shows its raw YYYY-MM-DD form. No year: every date in this app already lives inside a specific trip's date range. */
export function formatDateLong(date: string): string {
  const d = fromDateOnly(date)
  return `${WEEKDAY_LONG.format(d)} ${ordinal(d.getUTCDate())} ${MONTH_LONG.format(d)}`
}

/** Every date-only string from startDate to endDate, inclusive, in order. */
export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = []
  const cursor = fromDateOnly(startDate)
  const end = fromDateOnly(endDate)
  while (cursor <= end) {
    dates.push(toDateOnly(cursor))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}
