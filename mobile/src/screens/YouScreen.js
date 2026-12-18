import { useCallback, useEffect, useState } from 'react'
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { api } from '../api'
import { useAuth } from '../auth'
import { PRIVACY_URL } from '../config'
import { openWhatsapp, StoreHeader, storeStyles } from '../store-ui'
import { Button, Field } from '../ui'
import { colors, radius, space } from '../theme'
import AuthScreen from './AuthScreen'
import { DeleteAccountModal } from './Dashboard'

const money = (n) => `$${Number(n).toFixed(2)}`
const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// "You" — the account page, Amazon-style: your orders first, then your details.
// One account covers buying and selling; the shop itself lives in the Sell tab.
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

  const load = useCallback(async () => {
    try {
      const { orders } = await api('/me/purchases', { auth: true })
      setOrders(orders); setError(null)
    } catch (e) { setError(e.message) } finally { setRefreshing(false) }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))

  const first = (seller.name || '').trim().split(/\s+/)[0]
  const openShop = (slug) => navigation.navigate('Shops', { screen: 'Store', params: { slug } })

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: space.xxxl }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load() }} tintColor={colors.muted} />}
    >
      <View style={styles.hello}>
        <Text style={styles.helloTxt}>Hello, {first || 'there'}</Text>
        <Text style={styles.meta}>{seller.email}</Text>
      </View>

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

      {(orders || []).map((o) => <OrderCard key={o.id} order={o} onOpenShop={openShop} />)}

      <Details />

      <View style={styles.card}>
        <Row label="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL).catch(() => Alert.alert('Could not open', PRIVACY_URL))} />
        <Row label="Log out" onPress={logout} />
        <Row label="Delete my account" danger onPress={() => setDeleting(true)} last />
      </View>

      <DeleteAccountModal visible={deleting} onClose={() => setDeleting(false)} />
    </ScrollView>
  )
}

function OrderCard({ order: o, onOpenShop }) {
  const paid = o.status === 'paid'
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={[styles.shop, o.shop.live && styles.shopLink]} onPress={o.shop.live ? () => onOpenShop(o.shop.slug) : undefined} numberOfLines={1}>
          {o.shop.name}
        </Text>
        <Text style={[styles.badge, paid ? styles.badgePaid : styles.badgeWait]}>{paid ? 'Paid' : 'Awaiting payment'}</Text>
      </View>
      <Text style={styles.meta}>{when(o.createdAt)} · ref {o.reference}</Text>
      <View style={{ marginTop: space.sm }}>
        {o.items.map((i) => (
          <View key={i.id} style={styles.line}>
            <Text style={[styles.body, { flex: 1 }]} numberOfLines={2}>{i.qty} × {i.name}</Text>
            <Text style={styles.body}>{money(i.price * i.qty)}</Text>
          </View>
        ))}
        <View style={[styles.line, styles.totalRow]}>
          <Text style={styles.total}>Total</Text>
          <Text style={styles.total}>{money(o.total)}</Text>
        </View>
      </View>
      {!paid && o.shop.ecocashNumber ? (
        <Text style={[styles.meta, { marginTop: space.sm }]}>
          Pay {money(o.total)} by EcoCash to {o.shop.ecocashNumber}{o.shop.ecocashName ? ` (${o.shop.ecocashName})` : ''}, then send proof on WhatsApp.
        </Text>
      ) : null}
      <View style={styles.acts}>
        {o.whatsappUrl ? (
          <Pressable onPress={() => openWhatsapp(o.whatsappUrl)} style={[styles.smallBtn, { backgroundColor: colors.success, borderColor: colors.success }]}>
            <Text style={[styles.smallBtnTxt, { color: colors.onInk }]}>WhatsApp the seller</Text>
          </Pressable>
        ) : null}
        {o.shop.live ? (
          <Pressable onPress={() => onOpenShop(o.shop.slug)} style={styles.smallBtn}>
            <Text style={styles.smallBtnTxt}>Shop again</Text>
          </Pressable>
        ) : null}
      </View>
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
  card: { backgroundColor: colors.surface, padding: space.md, marginBottom: space.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cardTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.ink, marginBottom: 2 },
  shop: { flex: 1, fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink },
  shopLink: { color: colors.link },
  badge: { fontFamily: SANS_SEMI, fontSize: 11, letterSpacing: 0.4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  badgePaid: { backgroundColor: '#E6F4EA', color: colors.success },
  badgeWait: { backgroundColor: '#FFF3D6', color: '#8A5A00' },
  meta: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  body: { fontFamily: SANS, fontSize: 14, lineHeight: 20, color: colors.ink },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 2 },
  totalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, marginTop: space.xs, paddingTop: space.xs },
  total: { fontFamily: SANS_SEMI, fontSize: 15, color: colors.ink },
  acts: { flexDirection: 'row', gap: space.sm, marginTop: space.md, flexWrap: 'wrap' },
  smallBtn: { height: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.rule, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  smallBtnTxt: { fontFamily: SANS_SEMI, fontSize: 13, color: colors.ink },
  empty: { alignItems: 'center', padding: space.xl, gap: space.sm, backgroundColor: colors.surface, marginBottom: space.sm },
  emptyTitle: { fontFamily: SANS_SEMI, fontSize: 18, color: colors.ink },
  pill: { borderRadius: radius.pill, height: 44, marginTop: space.sm, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  rowTxt: { flex: 1, fontFamily: SANS, fontSize: 15, color: colors.ink },
  chev: { fontSize: 20, color: colors.muted },
})
