import { useState } from 'react'
import { Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { DEV_TEST_ACCOUNTS, devQuickSignIn, isLocalDevStack } from '@/lib/dev-auth'
import { supabase } from '@/lib/supabase'

type Stage = 'email' | 'code'

export default function SignIn() {
  const { colors } = useAppTheme()
  const { enterPreviewMode } = useAuth()
  const [stage, setStage] = useState<Stage>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [devLoading, setDevLoading] = useState<string | null>(null)

  async function devSignIn(devEmail: string) {
    setError(null)
    setDevLoading(devEmail)
    try {
      await devQuickSignIn(devEmail)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setDevLoading(null)
    }
  }

  async function sendCode() {
    const trimmed = email.trim()
    if (!trimmed) {
      setError('Enter your email.')
      return
    }
    setError(null)
    setLoading(true)
    const { error: sendError } = await supabase.auth.signInWithOtp({ email: trimmed })
    setLoading(false)
    if (sendError) {
      setError(sendError.message)
      return
    }
    setStage('code')
  }

  async function verifyCode() {
    const trimmed = code.trim()
    if (!trimmed) {
      setError('Enter the code from your email.')
      return
    }
    setError(null)
    setLoading(true)
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: trimmed,
      type: 'email',
    })
    setLoading(false)
    if (verifyError) {
      setError(verifyError.message)
      return
    }
    // No navigation call needed here: the root layout's Stack.Protected
    // guards re-evaluate the moment the auth state change lands in
    // AuthProvider, and swap to the signed-in screens on their own.
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps='handled'>
        <Text variant='display' size='h2'>
          Wayfare
        </Text>
        <Text color={colors.soft} style={{ marginTop: spacing.xs, marginBottom: spacing.xl }}>
          {stage === 'email'
            ? 'Sign in with your email — no password to remember.'
            : `We sent a code to ${email.trim()}.`}
        </Text>

        {stage === 'email' ? (
          <View>
            <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
              Email
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder='you@example.com'
              placeholderTextColor={colors.soft}
              autoCapitalize='none'
              autoCorrect={false}
              keyboardType='email-address'
              textContentType='emailAddress'
              autoComplete='email'
              style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
            />
            {error ? (
              <Text color={colors.blocker} style={{ marginTop: spacing.sm }}>
                {error}
              </Text>
            ) : null}
            <Button title='Send code' onPress={sendCode} loading={loading} style={{ marginTop: spacing.lg }} />
          </View>
        ) : (
          <View>
            <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
              Code
            </Text>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder='123456'
              placeholderTextColor={colors.soft}
              keyboardType='number-pad'
              textContentType='oneTimeCode'
              autoComplete='one-time-code'
              style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
            />
            {error ? (
              <Text color={colors.blocker} style={{ marginTop: spacing.sm }}>
                {error}
              </Text>
            ) : null}
            <Button
              title='Verify and sign in'
              onPress={verifyCode}
              loading={loading}
              style={{ marginTop: spacing.lg }}
            />
            <Button
              title='Use a different email'
              variant='ghost'
              onPress={() => {
                setStage('email')
                setCode('')
                setError(null)
              }}
              style={{ marginTop: spacing.sm }}
            />
          </View>
        )}

        {__DEV__ ? (
          <View style={[styles.devPanel, { borderColor: colors.line }]}>
            <Text variant='bodySemibold' size='label'>
              Preview mode
            </Text>
            <Text size='small' color={colors.soft} style={{ marginTop: spacing.hairline, marginBottom: spacing.sm }}>
              Jump straight to the app with a fake, local-only session — no Supabase stack, no network, nothing to start
              first. Every screen works off local SQLite alone; nothing here ever reaches a server, so nothing you
              create in preview will sync anywhere.
            </Text>
            <Button title='Preview without a server' variant='ghost' onPress={enterPreviewMode} />
          </View>
        ) : null}

        {__DEV__ && Platform.OS !== 'web' && isLocalDevStack() ? (
          <View style={[styles.devPanel, { borderColor: colors.info, backgroundColor: colors.infoBg }]}>
            <Text variant='bodySemibold' size='label' color={colors.info}>
              Local dev shortcuts
            </Text>
            <Text size='small' color={colors.soft} style={{ marginTop: spacing.hairline, marginBottom: spacing.sm }}>
              Reads the code straight out of Mailpit — only works against the local Supabase stack on a native build,
              never a build anyone else runs. (Not on web: Mailpit has no CORS headers, so a browser blocks it.)
            </Text>
            <View style={styles.devRow}>
              {DEV_TEST_ACCOUNTS.map((devEmail) => (
                <Button
                  key={devEmail}
                  title={devEmail.replace('@wayfare.test', '')}
                  variant='ghost'
                  loading={devLoading === devEmail}
                  disabled={devLoading !== null && devLoading !== devEmail}
                  onPress={() => devSignIn(devEmail)}
                  style={styles.devButton}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    padding: spacing.lg,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
    flexGrow: 1,
    justifyContent: 'center',
  },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.card, paddingHorizontal: spacing.md, fontSize: 16 },
  devPanel: { marginTop: spacing.xxl, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  devRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  devButton: { flexGrow: 1, minWidth: 100 },
})
