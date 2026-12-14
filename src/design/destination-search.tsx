import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'

import { sampleCities, searchDestinations, type DestinationSearchResult } from '@/lib/destination-index'

import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

export type DestinationSelection = {
  name: string
  countryCode: string
  countryName: string
  /** 'country' when only a country was picked (name implies it); 'city' once narrowed to a place within it. */
  level: 'country' | 'city'
}

type Props = {
  onAdd: (selection: DestinationSelection) => void
  placeholder: string
  autoFocus?: boolean
}

/**
 * One search field standing in for the old country -> state -> city cascade.
 * Matches countries and their capitals as the user types; picking a country
 * (rather than its capital) offers a sample of that country's other cities
 * right below, so narrower places stay reachable without a second picker.
 */
export function DestinationSearchField({ onAdd, placeholder, autoFocus }: Props) {
  const { colors } = useAppTheme()
  const [query, setQuery] = useState('')
  const [suggestFor, setSuggestFor] = useState<{ code: string; name: string } | null>(null)
  const [suggestedCities, setSuggestedCities] = useState<string[]>([])
  const [loadingSuggestions, setLoadingSuggestions] = useState(false)
  const requestId = useRef(0)

  const results = query.trim() ? searchDestinations(query) : []

  useEffect(() => {
    if (!suggestFor) return
    const id = ++requestId.current
    sampleCities(suggestFor.code).then((cities) => {
      if (requestId.current === id) {
        setSuggestedCities(cities)
        setLoadingSuggestions(false)
      }
    })
  }, [suggestFor])

  function pick(result: DestinationSearchResult) {
    if (result.kind === 'country') {
      onAdd({ name: result.countryName, countryCode: result.countryCode, countryName: result.countryName, level: 'country' })
      setSuggestFor({ code: result.countryCode, name: result.countryName })
      setLoadingSuggestions(true)
    } else {
      onAdd({ name: result.cityName, countryCode: result.countryCode, countryName: result.countryName, level: 'city' })
      setSuggestFor(null)
    }
    setQuery('')
  }

  function pickSuggestedCity(cityName: string) {
    if (!suggestFor) return
    onAdd({ name: cityName, countryCode: suggestFor.code, countryName: suggestFor.name, level: 'city' })
    setSuggestFor(null)
  }

  return (
    <View>
      <TextInput
        value={query}
        onChangeText={(text) => {
          setQuery(text)
          setSuggestFor(null)
        }}
        placeholder={placeholder}
        placeholderTextColor={colors.soft}
        autoFocus={autoFocus}
        style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
      />
      {results.length > 0 ? (
        <View style={[styles.resultsPanel, { borderColor: colors.line, backgroundColor: colors.bg }]}>
          {results.map((result) => (
            <Pressable
              key={result.kind === 'city' ? `city-${result.countryCode}-${result.cityName}` : `country-${result.countryCode}`}
              accessibilityRole='button'
              onPress={() => pick(result)}
              style={({ pressed }) => [styles.resultRow, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text size='body'>
                {result.kind === 'city' ? `${result.cityName}, ${result.countryName}` : result.countryName}
              </Text>
              {result.kind === 'country' ? (
                <Text size='small' color={colors.soft}>
                  Country
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {suggestFor && !loadingSuggestions && suggestedCities.length > 0 ? (
        <View style={styles.suggestionBlock}>
          <Text size='small' color={colors.soft} style={{ marginBottom: spacing.xs }}>
            Add a city in {suggestFor.name}?
          </Text>
          <View style={styles.suggestionRow}>
            {suggestedCities.map((city) => (
              <Pressable
                key={city}
                accessibilityRole='button'
                onPress={() => pickSuggestedCity(city)}
                style={[styles.suggestionChip, { borderColor: colors.line }]}
              >
                <Text size='small'>{city}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  resultsPanel: {
    marginTop: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  resultRow: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  suggestionBlock: { marginTop: spacing.sm },
  suggestionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  suggestionChip: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.chip,
    justifyContent: 'center',
  },
})
