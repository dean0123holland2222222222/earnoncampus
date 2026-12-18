import { useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../auth'
import { Button, Field, Text } from '../ui'
import { colors, space } from '../theme'
import AuthScreen from './AuthScreen'
import Dashboard from './Dashboard'

// The "Sell" tab. One account does both buying and selling, so there are three
// states: signed out → sign in; signed in without a shop → create one; signed
// in with a shop → the seller dashboard.
export default function SellScreen() {
  const { seller } = useAuth()
  if (!seller) return <AuthScreen intent="sell" />
  if (!seller.hasShop) return <CreateShop />
  return <Dashboard />
}

function CreateShop() {
  const insets = useSafeAreaInsets()
  const { seller, createShop, logout } = useAuth()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const submit = async () => {
    setError(null)
    if (!name.trim()) { setError('Give your shop a name.'); return }
    setBusy(true)
    try { await createShop(name.trim()) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: insets.top + space.xxl }]} keyboardShouldPersistTaps="handled">
        <Text variant="label" style={{ color: colors.muted }}>EarnOnCampus</Text>
        <Text variant="title" style={{ marginTop: space.sm }}>Set up your shop.</Text>
        <Text variant="body" style={{ marginTop: space.sm }}>
          Sell food, thrift, printing, hair, tutoring — anything students buy. Customers order in the app or from your shop link, and pay you directly with EcoCash.
        </Text>

        <View style={{ height: space.xxl }} />

        <Field label="Shop name" value={name} onChangeText={setName} placeholder="e.g. Tariro's Snacks" maxLength={80} autoCapitalize="words" />
        {error ? <Text variant="caption" color={colors.danger} style={{ marginBottom: space.md }}>{error}</Text> : null}
        <Button title="Create my shop" loading={busy} onPress={submit} style={{ marginTop: space.sm }} />

        <Text variant="caption" center style={{ marginTop: space.xl }}>Free for your first 14 days — no card needed.</Text>
        <Text variant="caption" center style={{ marginTop: space.xl }}>
          Signed in as {seller.email} ·{' '}
          <Text variant="caption" color={colors.accent} onPress={logout}>Log out</Text>
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.xl, paddingBottom: space.xxl },
})
