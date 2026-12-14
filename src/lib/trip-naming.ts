export type PendingDestination = {
  name: string
  countryCode: string
  countryName: string
}

/**
 * Mirrors how the destination chips already read: one place -> its own
 * name; two in the same country -> both names; three or more places, or
 * more than one country, -> the country (or countries) instead, since
 * listing every place stops being readable past that point.
 */
export function generateTripName(destinations: PendingDestination[]): string {
  if (destinations.length === 0) return ''

  const countries = [...new Map(destinations.map((d) => [d.countryCode, d.countryName])).values()]

  if (countries.length === 1) {
    if (destinations.length === 1) return destinations[0].name
    if (destinations.length === 2) return `${destinations[0].name} & ${destinations[1].name}`
    return countries[0]
  }

  if (countries.length === 2) return `${countries[0]} & ${countries[1]}`
  return `${countries[0]}, ${countries[1]} +${countries.length - 2}`
}
