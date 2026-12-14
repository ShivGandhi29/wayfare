import { getCountries } from 'countrycitystatejson/client'

import { cityLoaders } from './city-data/country-loaders.generated'
import topCitiesRaw from '../data/top-cities.json'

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

const COUNTRY_NAME_BY_CODE = new Map(ALL_COUNTRIES.map((c) => [c.shortName, c.name]))

// Each country's top 50 cities by real population (see
// scripts/generate-city-data.js), ~150KB total -- small enough to search
// instantly without waiting for a country to be picked first, and matches the
// per-country suggestion cap so nothing offered there is a dead end to search
// for directly. Capitals are searched separately below since a capital isn't
// always one of its country's biggest cities (Canberra, Naypyidaw,
// Washington D.C.).
const TOP_CITIES: { cityName: string; countryCode: string; countryName: string }[] = (topCitiesRaw as [string, string][]).map(
  ([cityName, countryCode]) => ({ cityName, countryCode, countryName: COUNTRY_NAME_BY_CODE.get(countryCode) ?? countryCode })
)

/**
 * Countries, their capitals, and each country's biggest cities by
 * population, searched by substring -- catches major non-capital cities
 * (Chongqing, Shanghai, Sydney, São Paulo) that a capital-only index would
 * miss. Smaller/less-populous cities are reached by picking a country first
 * (see sampleCities below).
 */
export function searchDestinations(query: string, limit = 20): DestinationSearchResult[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const results: DestinationSearchResult[] = []
  const seen = new Set<string>()
  function addCity(cityName: string, countryCode: string, countryName: string) {
    const key = `${cityName.toLowerCase()}|${countryCode}`
    if (seen.has(key)) return
    seen.add(key)
    results.push({ kind: 'city', countryCode, countryName, cityName })
  }

  for (const country of ALL_COUNTRIES) {
    if (country.capital && country.capital.toLowerCase().includes(q)) {
      addCity(country.capital, country.shortName, country.name)
    }
    if (country.name.toLowerCase().includes(q)) {
      results.push({ kind: 'country', countryCode: country.shortName, countryName: country.name })
    }
  }
  for (const city of TOP_CITIES) {
    if (city.cityName.toLowerCase().includes(q)) {
      addCity(city.cityName, city.countryCode, city.countryName)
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
 * A country's biggest cities, for "add a city in Japan?" suggestions once a
 * country is picked -- genuinely the most populous, not just alphabetical,
 * from a pre-generated per-country slice of all-the-cities (see
 * scripts/generate-city-data.js) so the suggestion is actually useful.
 */
export async function sampleCities(countryCode: string, limit = 6): Promise<string[]> {
  const loader = cityLoaders[countryCode.toUpperCase()]
  if (!loader) return []
  const cities = await loader()
  return cities.slice(0, limit)
}
