import { useEffect, useMemo, useState } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import CountryPicker, { type Country } from 'react-native-country-picker-modal'
import { getCities, getStatesByShort } from 'countrycitystatejson/client'

import { Button } from './button'
import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

export type DestinationSelection = { name: string; countryCode: string; countryName: string }

type Props = {
  onAdd: (selection: DestinationSelection) => void
  adding?: boolean
}

function countryName(country: Country): string {
  return typeof country.name === 'string' ? country.name : country.name.common
}

/**
 * A tap-to-open row + searchable bottom sheet, shared by the state and city
 * steps below (the country step uses react-native-country-picker-modal's
 * own picker instead, since it already does this itself with built-in flag
 * data).
 */
function ListField({
  label,
  value,
  placeholder,
  options,
  loading,
  disabled,
  onSelect,
}: {
  label: string
  value: string | null
  placeholder: string
  options: string[]
  loading?: boolean
  disabled?: boolean
  onSelect: (value: string) => void
}) {
  const { colors } = useAppTheme()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    return trimmed ? options.filter((o) => o.toLowerCase().includes(trimmed)) : options
  }, [options, query])

  function close() {
    setOpen(false)
    setQuery('')
  }

  return (
    <>
      <Pressable
        accessibilityRole='button'
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.field, { borderColor: colors.line, opacity: disabled ? 0.5 : 1 }]}
      >
        <View style={{ flex: 1 }}>
          <Text size='label' color={colors.soft}>
            {label}
          </Text>
          <Text variant='bodyMedium' size='body' color={value ? colors.ink : colors.soft}>
            {loading ? 'Loading…' : (value ?? placeholder)}
          </Text>
        </View>
        <Ionicons name='chevron-down' size={18} color={colors.soft} />
      </Pressable>

      <Modal visible={open} transparent animationType='slide' onRequestClose={close}>
        <View style={styles.modalRoot}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel='Close' onPress={close} />
          <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
            <View style={styles.sheetHeader}>
              <Text variant='display' size='h3'>
                {label}
              </Text>
              <Pressable accessibilityRole='button' accessibilityLabel='Close' onPress={close} hitSlop={8}>
                <Ionicons name='close' size={22} color={colors.soft} />
              </Pressable>
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${label.toLowerCase()}`}
              placeholderTextColor={colors.soft}
              style={[styles.search, { borderColor: colors.line, color: colors.ink }]}
            />
            <ScrollView style={styles.optionList} keyboardShouldPersistTaps='handled'>
              {filtered.map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole='button'
                  onPress={() => {
                    onSelect(option)
                    close()
                  }}
                  style={[styles.option, { minHeight: minTouchTarget }]}
                >
                  <Text size='body'>{option}</Text>
                </Pressable>
              ))}
              {filtered.length === 0 ? (
                <Text size='small' color={colors.soft} style={{ padding: spacing.md }}>
                  No matches.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  )
}

/**
 * Country -> state/region -> city, backed entirely by bundled offline data
 * (react-native-country-picker-modal for the country step, countrycitystatejson
 * for state/city) -- no network calls, unlike the live-API package this
 * replaced. "Add" only needs a country: a trip that just wants "Japan" as
 * one destination, not a specific city, is a legitimate choice, so state and
 * city stay optional and the destination name falls back city > state >
 * country. countryCode (ISO 3166-1 alpha-2) is what the hero gradient keys
 * off of later.
 */
export function DestinationPicker({ onAdd, adding }: Props) {
  const { colors } = useAppTheme()
  const [country, setCountry] = useState<Country | null>(null)
  const [state, setState] = useState<string | null>(null)
  const [city, setCity] = useState<string | null>(null)
  const [cities, setCities] = useState<string[]>([])
  const [loadingCities, setLoadingCities] = useState(false)

  const states = country ? (getStatesByShort(country.cca2) ?? []) : []

  useEffect(() => {
    if (!country || !state) return
    let cancelled = false
    getCities(country.cca2, state).then((result) => {
      if (cancelled) return
      setCities(result ?? [])
      setLoadingCities(false)
    })
    return () => {
      cancelled = true
    }
  }, [country, state])

  function submit() {
    if (!country) return
    const name = city ?? state ?? countryName(country)
    onAdd({ name, countryCode: country.cca2, countryName: countryName(country) })
    setCountry(null)
    setState(null)
    setCity(null)
    setCities([])
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={[styles.field, { borderColor: colors.line }]}>
        <View style={{ flex: 1 }}>
          <Text size='label' color={colors.soft}>
            Country
          </Text>
          <Text variant='bodyMedium' size='body' color={country ? colors.ink : colors.soft}>
            {country ? countryName(country) : 'Select a country'}
          </Text>
        </View>
        <CountryPicker
          countryCode={country?.cca2}
          withFilter
          withFlag
          withEmoji
          onSelect={(selected) => {
            setCountry(selected)
            setState(null)
            setCity(null)
            setCities([])
          }}
        />
      </View>

      <ListField
        label='State / region'
        value={state}
        placeholder='Select a state or region'
        options={states}
        disabled={!country}
        onSelect={(value) => {
          setState(value)
          setCity(null)
          setCities([])
          setLoadingCities(true)
        }}
      />

      <ListField
        label='City'
        value={city}
        placeholder='Select a city'
        options={cities}
        loading={loadingCities}
        disabled={!state}
        onSelect={setCity}
      />

      <Button title='Add destination' onPress={submit} loading={adding} disabled={!country} />
    </View>
  )
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: minTouchTarget + spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
  },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.panel,
    borderTopRightRadius: radius.panel,
    maxHeight: '80%',
    padding: spacing.lg,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  search: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    minHeight: minTouchTarget,
    fontSize: 16,
  },
  optionList: { marginTop: spacing.sm },
  option: { justifyContent: 'center', paddingHorizontal: spacing.xs },
})
