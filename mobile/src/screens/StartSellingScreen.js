import { useEffect, useState } from 'react'
import { Alert, KeyboardAvoidingView, Linking, ScrollView, StyleSheet, View } from 'react-native'
import { useNavigationState } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../auth'
import { RULES_URL } from '../config'
import { planLine, usePlan } from '../plan'
import { BANNED, RULES_VERSION } from '../rules'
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
  ['🪪', 'Verify your ID within 14 days: a student ID, or a national ID if you’re not a student.'],
]

function Register({ onBack }) {
  const insets = useSafeAreaInsets()
  const { createShop } = useAuth()
  const plan = usePlan()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const openRules = () => Linking.openURL(RULES_URL).catch(() => Alert.alert('Could not open', RULES_URL))

  const submit = async () => {
    setError(null)
    if (!name.trim()) { setError('Give your shop a name.'); return }
    setBusy(true)
    try { await createShop(name.trim(), RULES_VERSION) } catch (e) { setError(e.message); setBusy(false) }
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
        </View>

        <View style={styles.rules}>
          <Text variant="bodyStrong">What you can’t sell</Text>
          {BANNED.map((item) => (
            <View key={item} style={styles.rule}>
              <Text variant="caption" color={colors.danger} style={styles.ruleMark}>✕</Text>
              <Text variant="caption" style={{ flex: 1 }}>{item}</Text>
            </View>
          ))}
          <Text variant="caption" color={colors.accent} onPress={openRules} accessibilityRole="link" style={{ marginTop: space.sm }}>Read all the rules</Text>
        </View>

        <Field label="Shop name" value={name} onChangeText={(v) => { setName(v); setError(null) }} placeholder="e.g. Tariro's Snacks" maxLength={80} autoCapitalize="words" />
        {error ? <Text variant="caption" color={colors.danger} style={{ marginBottom: space.md }}>{error}</Text> : null}
        <Text variant="caption" style={{ marginBottom: space.md }}>
          By opening a shop, you agree to the EarnOnCampus rules. Listings that break them are removed, and shops can be hidden.
        </Text>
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
  price: { backgroundColor: colors.accentWash, borderRadius: radius.md, padding: space.lg, marginTop: space.xl },
  rules: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.rule, borderRadius: radius.md, padding: space.lg, marginTop: space.md, marginBottom: space.xl, gap: space.xs },
  rule: { flexDirection: 'row', gap: space.sm },
  ruleMark: { width: 14 },
})
