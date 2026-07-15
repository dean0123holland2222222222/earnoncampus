import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Pressable, ScrollView, Share, Text, View, StyleSheet } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import * as Location from 'expo-location'
import PagerView from 'react-native-pager-view'
import { api, uploadPhoto } from '../api'
import { useAuth } from '../auth'
import { Button, Field, Card } from '../ui'
import { colors, radius } from '../theme'
import { CATEGORIES } from '../categories'
import { APP_LINK } from '../config'

const money = (n) => `$${Number(n).toFixed(2)}`
const TABS = ['Products', 'Orders', 'Settings', 'Plan']

export default function Dashboard() {
  const { seller, logout } = useAuth()
  const [index, setIndex] = useState(0)
  const [orderBadge, setOrderBadge] = useState(0)
  const seenLatest = useRef(null)
  const pagerRef = useRef(null)

  // Poll for new paid orders while the dashboard is open and pop an in-app alert.
  // (OS push notifications when the app is closed need a standalone build — not
  // available in Expo Go.)
  useEffect(() => {
    let stopped = false
    const poll = async () => {
      try {
        const { orders } = await api('/me/orders', { auth: true }) // newest first
        if (seenLatest.current === null) {
          seenLatest.current = orders[0]?.id || 'none' // first load: don't alert for existing
          return
        }
        const fresh = []
        for (const o of orders) { if (o.id === seenLatest.current) break; fresh.push(o) }
        if (fresh.length) {
          seenLatest.current = orders[0].id
          setOrderBadge((b) => b + fresh.length)
          const o = fresh[0] // newest
          Alert.alert(
            '🛒 New order!',
            fresh.length === 1
              ? `${o.customer?.name || 'A customer'} · $${Number(o.total).toFixed(2)}`
              : `${fresh.length} new orders just came in.`
          )
        }
      } catch { /* ignore poll errors */ }
    }
    poll()
    const id = setInterval(() => { if (!stopped) poll() }, 20000)
    return () => { stopped = true; clearInterval(id) }
  }, [])

  const goTab = (i) => { pagerRef.current?.setPage(i); setIndex(i); if (TABS[i] === 'Orders') setOrderBadge(0) }
  const onPage = (e) => { const i = e.nativeEvent.position; setIndex(i); if (TABS[i] === 'Orders') setOrderBadge(0) }

  const shareShop = async () => {
    try {
      await Share.share({
        message:
          `🛒 Order from *${seller.businessName}* on EarnOnCampus!\n` +
          `Browse what I'm selling and pay easily with EcoCash — your order comes straight to me.\n\n` +
          `Get the app 👇\n${APP_LINK}`,
      })
    } catch { /* user dismissed */ }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.shopName}>{seller.businessName}</Text>
          <Text style={styles.shopLink}>earnoncampus · /{seller.slug}</Text>
        </View>
        <Pressable onPress={logout}><Text style={styles.logout}>Log out</Text></Pressable>
      </View>

      <Pressable onPress={shareShop} style={styles.shareBar}>
        <Text style={styles.shareTxt}>📣  Share my shop on WhatsApp</Text>
      </Pressable>

      <View style={styles.tabs}>
        {TABS.map((t, i) => (
          <Pressable key={t} onPress={() => goTab(i)} style={[styles.tab, index === i && styles.tabActive]}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[styles.tabTxt, index === i && styles.tabTxtActive]}>{t}</Text>
              {t === 'Orders' && orderBadge > 0 && (
                <View style={styles.tabBadge}><Text style={styles.tabBadgeTxt}>{orderBadge}</Text></View>
              )}
            </View>
          </Pressable>
        ))}
      </View>

      <PagerView ref={pagerRef} style={{ flex: 1 }} initialPage={0} onPageSelected={onPage}>
        <View key="0" style={{ flex: 1 }}><ProductsPanel /></View>
        <View key="1" style={{ flex: 1 }}><OrdersPanel /></View>
        <View key="2" style={{ flex: 1 }}><SettingsPanel /></View>
        <View key="3" style={{ flex: 1 }}><PlanPanel /></View>
      </PagerView>
    </View>
  )
}

// ── Products ────────────────────────────────────────────────────────────────
function ProductsPanel() {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // product or {} for new

  const load = useCallback(async () => {
    try { const { products } = await api('/me/products', { auth: true }); setProducts(products) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const del = (p) => Alert.alert('Delete item', `Remove "${p.name}"?`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { await api(`/me/products/${p.id}`, { method: 'DELETE', auth: true }); load() } },
  ])

  if (loading) return <Center><ActivityIndicator color={colors.primary} size="large" /></Center>

  return (
    <>
      <FlatList
        contentContainerStyle={{ padding: 16, paddingBottom: 90 }}
        data={products}
        keyExtractor={(p) => p.id}
        ListEmptyComponent={<Text style={styles.muted}>No products yet — your shop stays hidden from buyers until you add at least one. Tap “+ Add product” below to go live.</Text>}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: 10, flexDirection: 'row', alignItems: 'center' }}>
            {item.image
              ? <Image source={{ uri: item.image }} style={styles.thumbImg} />
              : <Text style={{ fontSize: 26, marginRight: 12 }}>{item.emoji || '🛍️'}</Text>}
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.muted}>{money(item.price)} · {item.category}{item.available === false ? ' · hidden' : ''}</Text>
            </View>
            <Pressable onPress={() => setEditing(item)}><Text style={styles.link}>Edit</Text></Pressable>
            <Pressable onPress={() => del(item)} style={{ marginLeft: 16 }}><Text style={[styles.link, { color: colors.danger }]}>Delete</Text></Pressable>
          </Card>
        )}
      />
      <View style={styles.fabWrap}>
        <Button title="+ Add product" onPress={() => setEditing({})} />
      </View>
      <ProductModal product={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
    </>
  )
}

function ProductModal({ product, onClose, onSaved }) {
  const isNew = product && !product.id
  const [form, setForm] = useState({ name: '', description: '', price: '', category: 'General', emoji: '🛍️', image: null, type: 'product' })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState(null)
  const isService = form.type === 'service'

  useEffect(() => {
    if (product) setForm({
      name: product.name || '', description: product.description || '',
      price: product.price != null ? String(product.price) : '',
      category: product.category || 'General', emoji: product.emoji || '🛍️',
      image: product.image || null, type: product.type || 'product',
    })
  }, [product])

  const pickPhoto = async () => {
    setError(null)
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { setError('Photo access was denied. Enable it in settings to add a photo.'); return }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true })
    if (result.canceled || !result.assets?.length) return
    setUploading(true)
    try {
      const url = await uploadPhoto(result.assets[0].uri)
      setForm((f) => ({ ...f, image: url }))
    } catch (e) { setError(e.message) } finally { setUploading(false) }
  }

  const save = async () => {
    setError(null)
    if (!form.name.trim() || form.price === '') { setError('Name and price are required.'); return }
    setSaving(true)
    try {
      const body = { ...form, price: Number(form.price) }
      if (isNew) await api('/me/products', { method: 'POST', body, auth: true })
      else await api(`/me/products/${product.id}`, { method: 'PUT', body, auth: true })
      onSaved()
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  return (
    <Modal visible={!!product} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.modal}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>{isNew ? 'Add product' : 'Edit product'}</Text>
          <Pressable onPress={onClose}><Text style={styles.close}>✕</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <View style={styles.segment}>
            <Pressable onPress={() => setForm({ ...form, type: 'product' })} style={[styles.segBtn, !isService && styles.segBtnActive]}>
              <Text style={[styles.segTxt, !isService && styles.segTxtActive]}>📦 Product</Text>
            </Pressable>
            <Pressable onPress={() => setForm({ ...form, type: 'service' })} style={[styles.segBtn, isService && styles.segBtnActive]}>
              <Text style={[styles.segTxt, isService && styles.segTxtActive]}>🧰 Service</Text>
            </Pressable>
          </View>
          <Text style={styles.segHint}>
            {isService
              ? 'A service (e.g. tutoring, hair, repairs). Buyers can book & pay, or message you to arrange details.'
              : 'A physical item buyers add to a cart and pay for.'}
          </Text>

          <Pressable onPress={pickPhoto} style={styles.photoBox}>
            {form.image ? (
              <Image source={{ uri: form.image }} style={styles.photo} />
            ) : (
              <View style={styles.photoEmpty}>
                <Text style={{ fontSize: 30 }}>📷</Text>
                <Text style={styles.muted}>{uploading ? 'Uploading…' : 'Add a photo'}</Text>
              </View>
            )}
            {uploading && <View style={styles.photoOverlay}><ActivityIndicator color="#fff" /></View>}
          </Pressable>
          {form.image ? (
            <Text onPress={() => setForm({ ...form, image: null })} style={[styles.link, { textAlign: 'center', marginBottom: 12 }]}>Remove photo</Text>
          ) : null}

          <Field label="Name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder={isService ? 'Maths tutoring (1hr)' : 'Beef burger'} />
          <Field label={isService ? 'Price from (USD)' : 'Price (USD)'} value={form.price} onChangeText={(v) => setForm({ ...form, price: v.replace(/[^0-9.]/g, '') })} placeholder="3.50" keyboardType="decimal-pad" />
          <Field label="Description" value={form.description} onChangeText={(v) => setForm({ ...form, description: v })} placeholder="Juicy beef with chips" />
          <Field label="Category" value={form.category} onChangeText={(v) => setForm({ ...form, category: v })} placeholder="Mains" />
          <Field label="Emoji" value={form.emoji} onChangeText={(v) => setForm({ ...form, emoji: v })} placeholder="🍔" />
          {error ? <Text style={styles.err}>{error}</Text> : null}
          <Button title={isNew ? 'Add product' : 'Save changes'} loading={saving} onPress={save} style={{ marginTop: 8 }} />
        </ScrollView>
      </View>
    </Modal>
  )
}

// ── Orders ────────────────────────────────────────────────────────────────
function OrdersPanel() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    try { const { orders } = await api('/me/orders', { auth: true }); setOrders(orders) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const setStatus = async (id, status) => {
    setOrders((os) => os.map((o) => (o.id === id ? { ...o, status } : o)))
    try { await api(`/me/orders/${id}`, { method: 'PATCH', auth: true, body: { status } }) } catch { load() }
  }

  if (loading) return <Center><ActivityIndicator color={colors.primary} size="large" /></Center>

  return (
    <FlatList
      contentContainerStyle={{ padding: 16 }}
      data={orders}
      keyExtractor={(o) => o.id}
      ListEmptyComponent={<Text style={styles.muted}>No orders yet. Share your shop to get your first sale!</Text>}
      renderItem={({ item }) => {
        const paid = item.status === 'paid'
        return (
          <Card style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={styles.itemName}>{item.customer?.name || 'Customer'}</Text>
              <Text style={[styles.badge, paid ? styles.badgePaid : styles.badgePending]}>{paid ? 'PAID' : 'PENDING'}</Text>
            </View>
            <Text style={styles.muted}>{item.items?.map((i) => `${i.qty}× ${i.name}`).join(', ')}</Text>
            {item.customer?.phone ? <Text style={styles.muted}>📞 {item.customer.phone}</Text> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={styles.itemName}>{money(item.total)}</Text>
              <Pressable onPress={() => setStatus(item.id, paid ? 'pending' : 'paid')}>
                <Text style={styles.link}>{paid ? 'Mark unpaid' : 'Mark paid ✓'}</Text>
              </Pressable>
            </View>
          </Card>
        )
      }}
    />
  )
}

// ── Settings ────────────────────────────────────────────────────────────────
function SettingsPanel() {
  const { seller, refresh, setSeller } = useAuth()
  const [form, setForm] = useState({
    businessName: seller.businessName || '', tagline: seller.tagline || '', whatsapp: seller.whatsapp || '',
    location: seller.location || '', hours: seller.hours || '', deliveryFee: String(seller.deliveryFee ?? 0),
    category: seller.category || 'Other', lat: seller.lat ?? null, lng: seller.lng ?? null,
    ecocashNumber: seller.ecocashNumber || '', ecocashName: seller.ecocashName || '',
  })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  const [locating, setLocating] = useState(false)

  const useMyLocation = async () => {
    setMsg(null); setLocating(true)
    try {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') { setMsg('Location permission denied.'); return }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced })
      const { latitude, longitude } = pos.coords
      let label = form.location
      try {
        const places = await Location.reverseGeocodeAsync({ latitude, longitude })
        const p = places?.[0]
        if (p && !form.location.trim()) label = [p.name || p.street, p.city].filter(Boolean).join(', ')
      } catch { /* geocode optional */ }
      setForm((f) => ({ ...f, lat: latitude, lng: longitude, location: label }))
      setMsg('Location pinned ✓')
    } catch {
      setMsg('Could not get your location. Try again outdoors.')
    } finally {
      setLocating(false)
    }
  }

  const save = async () => {
    setMsg(null); setSaving(true)
    try {
      const { seller: updated } = await api('/me', { method: 'PUT', auth: true, body: { ...form, deliveryFee: Number(form.deliveryFee) || 0 } })
      setSeller(updated); await refresh(); setMsg('Saved ✓')
    } catch (e) { setMsg(e.message) } finally { setSaving(false) }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Text style={styles.section}>Your shop</Text>
      <Field label="Business name" value={form.businessName} onChangeText={(v) => setForm({ ...form, businessName: v })} />
      <Field label="Tagline" value={form.tagline} onChangeText={(v) => setForm({ ...form, tagline: v })} placeholder="Best burgers on campus" />
      <Field label="WhatsApp number (with country code)" value={form.whatsapp} onChangeText={(v) => setForm({ ...form, whatsapp: v })} placeholder="263771234567" keyboardType="phone-pad" />
      <Field label="Location (area name)" value={form.location} onChangeText={(v) => setForm({ ...form, location: v })} placeholder="UZ Campus" />
      <Pressable onPress={useMyLocation} style={styles.locBtn}>
        <Text style={styles.locBtnTxt}>
          {locating ? 'Getting location…' : form.lat != null ? '📍 Location pinned — tap to update' : '📍 Pin my location (so buyers find me nearby)'}
        </Text>
      </Pressable>
      <Field label="Hours" value={form.hours} onChangeText={(v) => setForm({ ...form, hours: v })} placeholder="Mon–Fri 9–5" />

      <Text style={styles.fieldLabel}>Category</Text>
      <View style={styles.catWrap}>
        {CATEGORIES.map((c) => {
          const active = form.category === c.key
          return (
            <Pressable key={c.key} onPress={() => setForm({ ...form, category: c.key })} style={[styles.catChip, active && styles.catChipActive]}>
              <Text style={[styles.catChipTxt, active && styles.catChipTxtActive]}>{c.emoji} {c.key}</Text>
            </Pressable>
          )
        })}
      </View>

      <Field label="Delivery fee (USD)" value={form.deliveryFee} onChangeText={(v) => setForm({ ...form, deliveryFee: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" />

      <Text style={[styles.section, { marginTop: 16 }]}>Get paid (EcoCash)</Text>
      <Text style={styles.help}>Buyers send money straight to your EcoCash number. Money never touches EarnOnCampus — it goes directly to you.</Text>
      <Field label="EcoCash number" value={form.ecocashNumber} onChangeText={(v) => setForm({ ...form, ecocashNumber: v })} placeholder="077 123 4567" keyboardType="phone-pad" />
      <Field label="Account name (optional)" value={form.ecocashName} onChangeText={(v) => setForm({ ...form, ecocashName: v })} placeholder="e.g. Tendai Moyo" />

      {msg ? <Text style={[styles.muted, { color: msg === 'Saved ✓' ? colors.green : colors.danger }]}>{msg}</Text> : null}
      <Button title="Save" loading={saving} onPress={save} style={{ marginTop: 8 }} />
    </ScrollView>
  )
}

// ── Plan / subscription (seller pays the platform) ──────────────────────────
function PlanPanel() {
  const { seller } = useAuth()
  const [info, setInfo] = useState(null)

  const load = useCallback(async () => {
    try { setInfo(await api('/me/subscription', { auth: true })) } catch {}
  }, [])
  useEffect(() => { load() }, [load])

  const price = info ? money(info.price) : '$5'
  const ecocash = info?.ecocashNumber
  const opWhatsapp = info?.operatorWhatsapp

  const sendProof = () => {
    if (!opWhatsapp) return
    const msg = `Hi, I've paid ${price} for my EarnOnCampus seller subscription.\nShop: ${seller.businessName}\nMy email: ${seller.email}\n(Proof of payment attached.)`
    Linking.openURL(`https://wa.me/${opWhatsapp}?text=${encodeURIComponent(msg)}`)
  }

  const expires = info?.planExpiresAt || seller.planExpiresAt
  const live = expires && expires > Date.now()
  const daysLeft = expires ? Math.max(0, Math.ceil((expires - Date.now()) / (24 * 60 * 60 * 1000))) : 0

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Text style={styles.section}>Your plan</Text>
        <Text style={[styles.bigStatus, { color: live ? colors.green : colors.danger }]}>
          {live ? `Active · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : 'Inactive'}
        </Text>
        <Text style={styles.muted}>
          {live
            ? 'Your shop is visible in the marketplace and can take orders.'
            : 'Your shop is hidden until your subscription is active.'}
        </Text>
      </Card>

      <Card style={{ marginTop: 12 }}>
        <Text style={styles.itemName}>EarnOnCampus Seller — {price}/month</Text>
        <Text style={[styles.muted, { marginTop: 4 }]}>Keep your shop live, unlimited products, orders to WhatsApp.</Text>

        {ecocash ? (
          <>
            <Text style={[styles.muted, { marginTop: 12 }]}>To activate, send {price} via EcoCash to:</Text>
            <View style={styles.payBox}>
              <Text style={styles.payNum}>{ecocash}</Text>
            </View>
            <Button title="💬 Send proof on WhatsApp" variant="green" onPress={sendProof} style={{ marginTop: 6 }} />
            <Text style={[styles.muted, { marginTop: 8, fontSize: 12 }]}>
              After we confirm your payment, your shop is activated for a month.
            </Text>
          </>
        ) : (
          <Text style={[styles.muted, { marginTop: 12 }]}>Subscriptions aren’t set up yet. Check back soon.</Text>
        )}
      </Card>
    </ScrollView>
  )
}

function Center({ children }) { return <View style={styles.center}>{children}</View> }

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  shopName: { fontSize: 22, fontWeight: '800', color: colors.heading },
  shopLink: { color: colors.muted, fontSize: 13, marginTop: 2 },
  logout: { color: colors.primary, fontWeight: '600' },
  shareBar: { backgroundColor: colors.green, marginHorizontal: 16, marginBottom: 12, borderRadius: radius.pill, paddingVertical: 12, alignItems: 'center' },
  shareTxt: { color: '#fff', fontWeight: '700', fontSize: 15 },
  tabs: { flexDirection: 'row', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { paddingVertical: 12, paddingHorizontal: 12, marginRight: 4, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.primary },
  tabTxt: { color: colors.muted, fontWeight: '600' },
  tabTxtActive: { color: colors.heading },
  tabBadge: { backgroundColor: colors.primary, borderRadius: 10, minWidth: 18, height: 18, paddingHorizontal: 5, marginLeft: 5, alignItems: 'center', justifyContent: 'center' },
  tabBadgeTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  itemName: { fontWeight: '700', color: colors.heading, fontSize: 15 },
  link: { color: colors.primary, fontWeight: '600' },
  fieldLabel: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  catWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  catChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8, marginBottom: 8, backgroundColor: '#fff' },
  catChipActive: { backgroundColor: colors.heading, borderColor: colors.heading },
  catChipTxt: { color: colors.text, fontWeight: '600', fontSize: 13 },
  catChipTxtActive: { color: '#fff' },
  fabWrap: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: 18, fontWeight: '700', color: colors.heading },
  close: { fontSize: 20, color: colors.muted },
  segment: { flexDirection: 'row', backgroundColor: colors.accentSoft, borderRadius: radius.pill, padding: 4, marginBottom: 8 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: radius.pill, alignItems: 'center' },
  segBtnActive: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  segTxt: { color: colors.muted, fontWeight: '700', fontSize: 14 },
  segTxtActive: { color: colors.heading },
  segHint: { color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 14 },
  photoBox: { height: 180, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.accentSoft, overflow: 'hidden', marginBottom: 8, justifyContent: 'center', alignItems: 'center' },
  photo: { width: '100%', height: '100%' },
  photoEmpty: { alignItems: 'center', gap: 6 },
  thumbImg: { width: 46, height: 46, borderRadius: radius.sm, marginRight: 12, backgroundColor: colors.accentSoft },
  locBtn: { borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, paddingVertical: 11, alignItems: 'center', marginBottom: 12, backgroundColor: colors.accentSoft },
  locBtnTxt: { color: colors.primaryDark, fontWeight: '600', fontSize: 13 },
  photoOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center' },
  err: { color: colors.danger, marginTop: 8 },
  section: { fontSize: 16, fontWeight: '700', color: colors.heading, marginBottom: 10 },
  help: { color: colors.muted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
  badge: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  badgePaid: { backgroundColor: '#dcfce7', color: '#15803d' },
  badgePending: { backgroundColor: '#fef3c7', color: '#b45309' },
  bigStatus: { fontSize: 20, fontWeight: '800', marginBottom: 4 },
  payBox: { backgroundColor: colors.accentSoft, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingVertical: 14, alignItems: 'center', marginVertical: 10 },
  payNum: { fontSize: 24, fontWeight: '800', color: colors.heading, letterSpacing: 1 },
})
