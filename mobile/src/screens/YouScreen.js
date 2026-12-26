import { useCallback, useEffect, useState } from 'react'
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { api } from '../api'
import { useAuth } from '../auth'
import { PRIVACY_URL, RULES_URL } from '../config'
import { planLine, usePlan } from '../plan'
import { ORDER_BADGES, orderState, PayModal } from '../pay'
import { openWhatsapp, StoreHeader, storeStyles } from '../store-ui'
import { Button, Field } from '../ui'
import { deliveryLabel } from '../campuses'
import { PressScale } from '../motion'
import { colors, radius, space } from '../theme'
import AuthScreen from './AuthScreen'
import { DeleteAccountModal } from './Dashboard'

const money = (n) => `$${Number(n).toFixed(2)}`
const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// "You" — the account page, Amazon-style: your orders first, then your details.
// One account covers buying and selling. Buyers get one "Start selling" line
// here; once they have a shop, it lives in the Sell tab.
export default function YouScreen({ navigation }) {
  const { seller } = useAuth()
  return (
    <View style={storeStyles.page}>
      <StoreHeader />
      {seller ? <Account navigation={navigation} /> : (
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          <AuthScreen intent="account" embedded />
        </View>
      )}
    </View>
  )
}

function Account({ navigation }) {
  const { seller, logout } = useAuth()
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [paying, setPaying] = useState(null)

  const load = useCallback(async () => {
    try {
      const { orders } = await api('/me/purchases', { auth: true })
      setOrders(orders); setError(null)
    } catch (e) { setError(e.message) } finally { setRefreshing(false) }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))

  const first = (seller.name || '').trim().split(/\s+/)[0]
  const message = (o) => navigation.navigate('Chat', { orderId: o.id, orderRef: o.reference, title: o.shopName })
  const openShop = (slug) => navigation.navigate('Shops', { screen: 'Store', params: { slug } })

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: space.xxxl }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load() }} tintColor={colors.muted} />}
    >
      <View style={styles.hello}>
        <Text style={styles.helloTxt}>Hello, {first || 'there'}</Text>
        <Text style={[styles.meta, { color: '#CFC7C0' }]}>{seller.email}</Text>
      </View>

      {!seller.hasShop ? <StartSelling onPress={() => navigation.navigate('StartSelling')} /> : null}

      <Text style={storeStyles.secTitle}>
        Your orders  {orders?.length ? <Text style={storeStyles.secCount}>{orders.length}</Text> : null}
      </Text>

      {error ? <Text style={[storeStyles.muted, { color: colors.danger, padding: space.md }]}>{error}</Text> : null}
      {orders === null && !error ? <Text style={[storeStyles.muted, { padding: space.lg }]}>Loading your orders…</Text> : null}
      {orders?.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No orders yet</Text>
          <Text style={storeStyles.muted}>Everything you order in the app shows up here.</Text>
          <Button title="Start shopping" variant="amber" style={styles.pill} onPress={() => navigation.navigate('Shops', { screen: 'Marketplace' })} />
        </View>
      ) : null}

      {(orders || []).map((o) => (
        <OrderCard key={o.id} order={o} onOpenShop={openShop} onMessage={() => message(forPay(o))} onPay={() => setPaying(forPay(o))} />
      ))}

      <Details />

      <View style={styles.card}>
        <Row label="EarnOnCampus rules" onPress={() => Linking.openURL(RULES_URL).catch(() => Alert.alert('Could not open', RULES_URL))} />
        <Row label="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL).catch(() => Alert.alert('Could not open', PRIVACY_URL))} />
        <Row label="Log out" onPress={logout} />
        <Row label="Delete my account" danger onPress={() => setDeleting(true)} last />
      </View>

      <PayModal order={paying} onClose={() => setPaying(null)} onMessage={message} onChanged={load} />
      <DeleteAccountModal visible={deleting} onClose={() => setDeleting(false)} />
    </ScrollView>
  )
}

function StartSelling({ onPress }) {
  const plan = usePlan()
  return (
    <PressScale to={0.98} onPress={onPress} style={styles.start} accessibilityRole="button">
      <Text style={{ fontSize: 22 }}>🏪</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.startTitle}>Start selling</Text>
        <Text style={styles.meta}>Open a shop. {planLine(plan)}</Text>
      </View>
      <Text style={styles.chev}>›</Text>
    </PressScale>
  )
}

// An order from the history, in the shape the pay page takes.
const forPay = (o) => ({ ...o, shopName: o.shop.name, ecocashNumber: o.shop.ecocashNumber, ecocashName: o.shop.ecocashName })

function OrderCard({ order: o, onOpenShop, onMessage, onPay }) {
  const state = orderState(o)
  const badge = ORDER_BADGES[state]
  const delivery = o.total - o.items.reduce((s, i) => s + i.price * i.qty, 0)
  const links = [
    o.shop.slug && { label: 'Message', go: onMessage },
    o.whatsappUrl && { label: 'WhatsApp', go: () => openWhatsapp(o.whatsappUrl) },
    o.shop.live && { label: 'Shop again', go: () => onOpenShop(o.shop.slug) },
  ].filter(Boolean)
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={[styles.shop, o.shop.live && styles.shopLink]} onPress={o.shop.live ? () => onOpenShop(o.shop.slug) : undefined} numberOfLines={1}>
          {o.shop.name}
        </Text>
        <Text style={[styles.badge, badge.style]}>{badge.label}</Text>
      </View>
      <Text style={styles.meta}>{when(o.createdAt)} · ref {o.reference}{o.fulfilment ? ` · ${deliveryLabel(o.fulfilment)}` : ''}</Text>
      <View style={{ marginTop: space.sm }}>
        {o.items.map((i) => (
          <View key={i.id} style={styles.line}>
            <Text style={[styles.body, { flex: 1 }]} numberOfLines={2}>{i.qty} × {i.name}</Text>
            <Text style={styles.body}>{money(i.price * i.qty)}</Text>
          </View>
        ))}
        {delivery > 0.004 ? <View style={styles.line}><Text style={styles.body}>Delivery</Text><Text style={styles.body}>{money(delivery)}</Text></View> : null}
        <View style={[styles.line, styles.totalRow]}>
          <Text style={styles.total}>Total</Text>
          <Text style={styles.total}>{money(o.total)}</Text>
        </View>
      </View>
      {state === 'claimed' ? (
        <Text style={[styles.meta, { marginTop: space.xs }]}>
          You said you paid on {when(o.buyerPaid.at)}{o.buyerPaid.code ? ` · code ${o.buyerPaid.code}` : ''}
        </Text>
      ) : null}
      {state === 'due' && o.shop.slug ? <Button title={`Pay ${money(o.total)}`} variant="buy" style={styles.pill} onPress={onPay} /> : null}
      {links.length ? (
        <View style={styles.acts}>
          {links.map((l) => <Text key={l.label} style={styles.act} onPress={l.go} accessibilityRole="button">{l.label}</Text>)}
        </View>
      ) : null}
    </View>
  )
}

// Name and phone prefill every checkout, so they're worth keeping right.
function Details() {
  const { seller, updateMe } = useAuth()
  const [name, setName] = useState(seller.name || '')
  const [phone, setPhone] = useState(seller.phone || '')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setName(seller.name || ''); setPhone(seller.phone || '') }, [seller.name, seller.phone])

  const dirty = name.trim() !== (seller.name || '') || phone.trim() !== (seller.phone || '')
  const save = async () => {
    setMsg(null); setBusy(true)
    try { await updateMe({ name: name.trim(), phone: phone.trim() }); setMsg('Saved ✓') }
    catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Your details</Text>
      <Text style={[styles.meta, { marginBottom: space.md }]}>Filled in for you at checkout, and sent to the seller with each order.</Text>
      <Field label="Your name" value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" />
      <Field label="Phone number" value={phone} onChangeText={setPhone} placeholder="077 123 4567" keyboardType="phone-pad" maxLength={30} />
      {msg ? <Text style={[styles.meta, { color: msg === 'Saved ✓' ? colors.success : colors.danger, marginBottom: space.sm }]}>{msg}</Text> : null}
      <Button title="Save" variant="plain" loading={busy} disabled={!dirty} onPress={save} style={styles.pill} />
    </View>
  )
}

function Row({ label, onPress, danger, last }) {
  return (
    <Pressable onPress={onPress} style={[styles.row, !last && styles.rowRule]}>
      <Text style={[styles.rowTxt, danger && { color: colors.danger }]}>{label}</Text>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  )
}

const SANS = 'Inter_400Regular'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  hello: { backgroundColor: colors.head2, paddingHorizontal: space.md, paddingVertical: space.md },
  helloTxt: { fontFamily: SANS_SEMI, fontSize: 20, color: colors.onHead },
  start: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, marginHorizontal: space.md, marginTop: space.md },
  startTitle: { fontFamily: SANS_SEMI, fontSize: 15, lineHeight: 21, color: colors.ink },
  card: { backgroundColor: colors.surface, padding: space.md, marginBottom: space.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cardTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.ink, marginBottom: 2 },
  shop: { flex: 1, fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink },
  shopLink: { color: colors.link },
  badge: { fontFamily: SANS_SEMI, fontSize: 11, letterSpacing: 0.4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  meta: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  body: { fontFamily: SANS, fontSize: 14, lineHeight: 20, color: colors.ink },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 2 },
  totalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, marginTop: space.xs, paddingTop: space.xs },
  total: { fontFamily: SANS_SEMI, fontSize: 15, color: colors.ink },
  acts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xl, marginTop: space.sm },
  act: { fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 34, color: colors.link },
  empty: { alignItems: 'center', padding: space.xl, gap: space.sm, backgroundColor: colors.surface, marginBottom: space.sm },
  emptyTitle: { fontFamily: SANS_SEMI, fontSize: 18, color: colors.ink },
  pill: { borderRadius: radius.pill, height: 44, marginTop: space.sm, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  rowTxt: { flex: 1, fontFamily: SANS, fontSize: 15, color: colors.ink },
  chev: { fontSize: 20, color: colors.muted },
})
