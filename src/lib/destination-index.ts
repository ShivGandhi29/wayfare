import { getCities, getCountries, getStatesByShort } from 'countrycitystatejson/client'

export type DestinationSearchResult =
  | { kind: 'country'; countryCode: string; countryName: string }
  | { kind: 'city'; countryCode: string; countryName: string; cityName: string }

type CountryEntry = { shortName: string; name: string; capital: string }

// getCountries() is the small (~300KB) synchronous metadata table -- country
// names, codes and capitals only, no city payloads -- so building this index
// once at module scope costs nothing per keystroke later.
const ALL_COUNTRIES: CountryEntry[] = getCountries()
  .filter((c): c is CountryEntry & { shortName: string; name: string } => Boolean(c.shortName && c.name))
  .map((c) => ({ shortName: c.shortName, name: c.name, capital: c.capital ?? '' }))

/**
 * Countries, plus their capitals, searched by substring. Capitals are the
 * only cities cheap enough to offer instantly -- the full world city list is
 * ~12MB, too much to bundle just for a search box. Smaller cities are
 * reached by picking a country first (see sampleCities below).
 */
export function searchDestinations(query: string, limit = 20): DestinationSearchResult[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const results: DestinationSearchResult[] = []
  for (const country of ALL_COUNTRIES) {
    if (country.capital && country.capital.toLowerCase().includes(q)) {
      results.push({ kind: 'city', countryCode: country.shortName, countryName: country.name, cityName: country.capital })
    }
    if (country.name.toLowerCase().includes(q)) {
      results.push({ kind: 'country', countryCode: country.shortName, countryName: country.name })
    }
  }

  results.sort((a, b) => {
    const aLabel = (a.kind === 'city' ? a.cityName : a.countryName).toLowerCase()
    const bLabel = (b.kind === 'city' ? b.cityName : b.countryName).toLowerCase()
    const aStarts = aLabel.startsWith(q) ? 0 : 1
    const bStarts = bLabel.startsWith(q) ? 0 : 1
    return aStarts - bStarts
  })

  return results.slice(0, limit)
}

/**
 * A readable sample of a country's cities, for "add a city in Japan?"
 * suggestions once a country is picked. Alphabetical, not population-ranked
 * -- the dataset doesn't carry populations, so this doesn't claim to.
 */
export async function sampleCities(countryCode: string, limit = 6): Promise<string[]> {
  const states = getStatesByShort(countryCode)
  if (!states || states.length === 0) return []

  const found = new Set<string>()
  for (const state of states) {
    if (found.size >= limit) break
    const cities = await getCities(countryCode, state)
    cities?.forEach((city) => found.add(city))
  }

  return [...found].sort((a, b) => a.localeCompare(b)).slice(0, limit)
}
