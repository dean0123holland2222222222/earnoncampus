import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native'
import { useNavigationState } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../auth'
import { planLine, usePlan } from '../plan'
import { PageHeader } from '../store-ui'
import { Button, Field, Text } from '../ui'
import { colors, radius, space } from '../theme'
import AuthScreen from './AuthScreen'

// Registering as a seller. Buyers never see the seller side of the app: they
// get here from "Start selling" in the You tab, or by choosing it at sign-up.
// It's the same account, with a shop added, so their orders and chats stay
// where they are. Once the shop exists, the Sell tab appears.
export default function StartSellingScreen({ navigation }) {
  const { seller } = useAuth()
  const hasShop = Boolean(seller?.hasShop)

  // Registered, or logged in to an account that already has a shop: go to the
  // Sell tab. It only exists once the tabs have caught up with the new shop,
  // and jumping any sooner is ignored.
  const tabReady = useNavigationState((s) => s.routes.some((r) => r.name === 'Tabs' && r.state?.routes?.some((t) => t.name === 'Sell')))
  useEffect(() => { if (hasShop && tabReady) navigation.popTo('Tabs', { screen: 'Sell' }) }, [hasShop, tabReady, navigation])

  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.popTo('Tabs'))
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PageHeader title="Start selling" onBack={back} />
      {!seller ? <AuthScreen intent="sell" embedded /> : hasShop ? null : <Register onBack={back} />}
    </View>
  )
}

const POINTS = [
  ['🛍️', 'Add what you sell. Buyers find it by campus, or from your shop link.'],
  ['💵', 'Buyers pay you directly for their orders.'],
  ['🪪', 'Verify your ID in your first days: a student ID, or a national ID if you’re not a student.'],
]

function Register({ onBack }) {
  const insets = useSafeAreaInsets()
  const { createShop } = useAuth()
  const plan = usePlan()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const submit = async () => {
    setError(null)
    if (!name.trim()) { setError('Give your shop a name.'); return }
    setBusy(true)
    try { await createShop(name.trim()) } catch (e) { setError(e.message); setBusy(false) }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingBottom: insets.bottom + space.xxl }]} keyboardShouldPersistTaps="handled">
        <Text variant="title">Register as a seller.</Text>
        <Text variant="body" style={{ marginTop: space.sm }}>
          Open a shop with the account you already have. Your orders and messages stay as they are.
        </Text>

        <View style={{ marginTop: space.lg, gap: space.md }}>
          {POINTS.map(([icon, line]) => (
            <View key={icon} style={styles.point}>
              <Text style={styles.icon}>{icon}</Text>
              <Text variant="body" style={{ flex: 1 }}>{line}</Text>
            </View>
          ))}
        </View>

        <View style={styles.price}>
          <Text variant="heading">{planLine(plan)}</Text>
          <Text variant="caption" style={{ marginTop: space.xs }}>
            Nothing is charged automatically. If you stop, your shop is hidden and you can still buy.
          </Text>
        </View>

        <Field label="Shop name" value={name} onChangeText={(v) => { setName(v); setError(null) }} placeholder="e.g. Tariro's Snacks" maxLength={80} autoCapitalize="words" />
        {error ? <Text variant="caption" color={colors.danger} style={{ marginBottom: space.md }}>{error}</Text> : null}
        <Button title="Open my shop" loading={busy} onPress={submit} />
        <Button title="Not now, I’m just buying" variant="ghost" disabled={busy} onPress={onBack} style={{ marginTop: space.xs }} />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.xl, paddingTop: space.xl },
  point: { flexDirection: 'row', gap: space.md },
  icon: { fontSize: 20, lineHeight: 25, width: 28 },
  price: { backgroundColor: colors.accentWash, borderRadius: radius.md, padding: space.lg, marginTop: space.xl, marginBottom: space.xl },
})
