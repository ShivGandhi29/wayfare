import { fromDateOnly } from './dates'

export type PendingDestination = {
  name: string
  countryCode: string
  countryName: string
}

const MONTH_SHORT = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })

/**
 * Mirrors how the destination chips already read: one place -> its own
 * name; two in the same country -> both names; three or more places, or
 * more than one country, -> the country (or countries) instead, since
 * listing every place stops being readable past that point. A known start
 * date appends a short month/year -- helps tell repeat trips apart.
 */
export function generateTripName(destinations: PendingDestination[], startDate?: string | null): string {
  if (destinations.length === 0) return ''

  const countries = [...new Map(destinations.map((d) => [d.countryCode, d.countryName])).values()]

  let base: string
  if (countries.length === 1) {
    if (destinations.length === 1) base = destinations[0].name
    else if (destinations.length === 2) base = `${destinations[0].name} & ${destinations[1].name}`
    else base = countries[0]
  } else if (countries.length === 2) {
    base = `${countries[0]} & ${countries[1]}`
  } else {
    base = `${countries[0]}, ${countries[1]} +${countries.length - 2}`
  }

  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return base
  const d = fromDateOnly(startDate)
  if (Number.isNaN(d.getTime())) return base
  return `${base} · ${MONTH_SHORT.format(d)} ${d.getUTCFullYear()}`
}
