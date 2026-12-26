import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Pressable, RefreshControl, ScrollView, Share, Text, View, StyleSheet } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as Location from 'expo-location'
import PagerView from 'react-native-pager-view'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, uploadPhoto, uploadIdDocument } from '../api'
import { useAuth } from '../auth'
import { useInbox } from '../inbox'
import { CampusPicker, campusName, deliveryLabel, DELIVERY_OPTIONS, FEE_METHODS, useCampuses } from '../campuses'
import { Button, Field, Card } from '../ui'
import { colors, radius, space } from '../theme'
import { CATEGORIES, CATEGORY_KEYS } from '../categories'
import { photoUrl, PRIVACY_URL, shopLink } from '../config'
import { dayLabel } from '../plan'

const money = (n) => `$${Number(n).toFixed(2)}`
const TABS = ['Products', 'Orders', 'Settings', 'Plan']

export default function Dashboard() {
  const { seller, logout } = useAuth()
  const { unread } = useInbox()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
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

  // The link opens the shop in any phone browser — buyers don't need the app.
  const link = shopLink(seller.slug)
  const shareShop = async () => {
    try {
      await Share.share({
        message:
          `🛒 Order from *${seller.businessName}* on EarnOnCampus!\n` +
          `See what I'm selling, order in a few taps and pay with EcoCash — your order comes straight to me on WhatsApp.\n\n` +
          `👉 ${link}`,
      })
    } catch { /* user dismissed */ }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.shopName}>{seller.businessName}</Text>
          <Text style={styles.shopLink} onPress={shareShop}>{link.replace(/^https?:\/\//, '')}</Text>
        </View>
        <Pressable onPress={() => navigation.navigate('Inbox')} hitSlop={8} style={{ marginRight: 16 }} accessibilityLabel={`Messages, ${unread} unread`}>
          <Text style={[styles.logout, unread > 0 && { color: colors.accent }]}>Messages{unread ? ` · ${unread}` : ''}</Text>
        </Pressable>
        <Pressable onPress={logout}><Text style={styles.logout}>Log out</Text></Pressable>
      </View>

      <Pressable onPress={shareShop} style={styles.shareBar}>
        <Text style={styles.shareTxt}>Share my shop on WhatsApp</Text>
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
        <View key="0" style={{ flex: 1 }}><ProductsPanel onGoSettings={() => goTab(2)} /></View>
        <View key="1" style={{ flex: 1 }}><OrdersPanel /></View>
        <View key="2" style={{ flex: 1 }}><SettingsPanel /></View>
        <View key="3" style={{ flex: 1 }}><PlanPanel /></View>
      </PagerView>
    </View>
  )
}

// ── Setup checklist ─────────────────────────────────────────────────────────
// A new shop can look "done" with one product and still fail every buyer: no
// WhatsApp means orders go nowhere, no EcoCash means nobody knows where to pay,
// and no ID means the shop vanishes when the trial ends. Say so up front, and
// disappear once everything is in place.
function SetupChecklist({ productCount, onAddProduct, onGoSettings }) {
  const { seller } = useAuth()
  const idStatus = seller.verification?.status || 'none'
  const steps = [
    { done: productCount > 0, label: 'Add your first product', go: onAddProduct },
    { done: Boolean(seller.whatsapp), label: 'Add your WhatsApp number — orders arrive there', go: onGoSettings },
    { done: Boolean(seller.ecocashNumber), label: 'Add your EcoCash number — buyers pay you directly', go: onGoSettings },
    {
      done: idStatus === 'verified' || idStatus === 'pending',
      label: idStatus === 'pending' ? 'ID sent — under review'
        : idStatus === 'rejected' ? 'Your ID wasn’t accepted — upload a new photo'
          : 'Verify your ID (student or national ID)',
      go: onGoSettings,
    },
  ]
  const doneCount = steps.filter((s) => s.done).length
  if (doneCount === steps.length) return null

  return (
    <Card style={{ marginBottom: 14 }}>
      <Text style={styles.itemName}>Get your shop ready · {doneCount} of {steps.length}</Text>
      {steps.map((s) => (
        <Pressable key={s.label} onPress={s.done ? undefined : s.go} disabled={s.done} style={styles.stepRow}>
          <Text style={[styles.stepMark, s.done && { color: colors.success }]}>{s.done ? '✓' : '○'}</Text>
          <Text style={[styles.stepTxt, s.done && styles.stepTxtDone]}>{s.label}</Text>
          {!s.done ? <Text style={styles.link}>→</Text> : null}
        </Pressable>
      ))}
    </Card>
  )
}

// ── Products ────────────────────────────────────────────────────────────────
function ProductsPanel({ onGoSettings }) {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null) // product or {} for new

  // A failed load must never look like an empty shop: a seller told their
  // products are gone may re-add them all and end up with duplicates.
  const load = useCallback(async () => {
    setError(null)
    try { const { products } = await api('/me/products', { auth: true }); setProducts(products) }
    catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const del = (p) => Alert.alert('Delete item', `Remove "${p.name}"?`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete', style: 'destructive', onPress: async () => {
        try { await api(`/me/products/${p.id}`, { method: 'DELETE', auth: true }); load() }
        catch (e) { Alert.alert('Could not delete', e.message) }
      },
    },
  ])

  if (loading) return <Center><ActivityIndicator color={colors.ink} size="large" /></Center>

  return (
    <>
      <FlatList
        contentContainerStyle={{ padding: 16, paddingBottom: 90 }}
        data={products}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={error ? null : (
          <SetupChecklist productCount={products.length} onAddProduct={() => setEditing({})} onGoSettings={onGoSettings} />
        )}
        ListEmptyComponent={error
          ? (
            <View>
              <Text style={[styles.muted, { color: colors.danger }]}>{error}</Text>
              <Pressable onPress={load} style={{ paddingVertical: 14 }}><Text style={styles.link}>Try again</Text></Pressable>
            </View>
          )
          : <Text style={styles.muted}>No products yet — your shop stays hidden from buyers until you add at least one. Tap “+ Add product” below to go live.</Text>}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: 10, flexDirection: 'row', alignItems: 'center' }}>
            {item.image
              ? <Image source={{ uri: photoUrl(item.image) }} style={styles.thumbImg} />
              : <Text style={{ fontSize: 26, marginRight: 12 }}>{item.emoji || '🛍️'}</Text>}
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.muted}>{money(item.price)} · {item.category}{item.available === false ? ' · hidden' : ''}</Text>
              {item.campuses?.length
                ? <Text style={styles.muted} numberOfLines={1}>📍 {item.campuses.join(', ')}</Text>
                : <Text style={[styles.muted, { color: colors.danger }]} onPress={() => setEditing(item)}>Add the campus and delivery ›</Text>}
            </View>
            <Pressable onPress={() => setEditing(item)}><Text style={styles.link}>Edit</Text></Pressable>
            <Pressable onPress={() => del(item)} style={{ marginLeft: 16 }}><Text style={[styles.link, { color: colors.danger }]}>Delete</Text></Pressable>
          </Card>
        )}
      />
      <View style={styles.fabWrap}>
        <Button title="+ Add product" onPress={() => setEditing({})} />
      </View>
      <ProductModal product={editing} defaults={newestWhereAndHow(products)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
    </>
  )
}

// Most sellers list everything at the same campus with the same delivery, so
// a new listing starts with what their newest one has.
function newestWhereAndHow(products) {
  const newest = [...products].reverse()
  return {
    campuses: newest.find((p) => p.campuses?.length)?.campuses || [],
    delivery: newest.find((p) => p.type !== 'service' && p.delivery?.length)?.delivery || [],
  }
}

function ProductModal({ product, defaults, onClose, onSaved }) {
  const insets = useSafeAreaInsets()
  const { seller } = useAuth()
  const campusList = useCampuses()
  const isNew = product && !product.id
  const [form, setForm] = useState({ name: '', description: '', price: '', category: 'General', emoji: '🛍️', image: null, type: 'product', campuses: [], delivery: [] })
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [error, setError] = useState(null)
  const isService = form.type === 'service'

  // The AI button only shows when the server has AI switched on.
  const [aiOn, setAiOn] = useState(true)
  useEffect(() => { api('/info').then((i) => { if (i.aiHelper === false) setAiOn(false) }).catch(() => {}) }, [])

  // The AI's answer shows right under its button, where the seller is looking.
  // (Shown at the bottom of the form, it looked like the button did nothing.)
  const [aiNote, setAiNote] = useState(null)
  const assist = async () => {
    setAiNote(null)
    if (!form.name.trim()) { setAiNote({ text: 'Type a name first, then tap Write with AI.' }); return }
    setAiBusy(true)
    try {
      const { suggestion, enabled, problem } = await api('/me/assist', { method: 'POST', auth: true, body: { name: form.name, categories: CATEGORY_KEYS } })
      if (suggestion?.description) {
        setForm((f) => ({ ...f, description: suggestion.description, category: suggestion.category || f.category }))
        setAiNote({ ok: true, text: 'Written by AI. Check it, change anything that isn’t right, then save.' })
      } else setAiNote({ text: AI_PROBLEMS[enabled === false ? 'off' : problem] || AI_PROBLEMS.empty })
    } catch (e) { setAiNote({ text: e.message }) } finally { setAiBusy(false) }
  }

  useEffect(() => {
    if (product) setForm({
      name: product.name || '', description: product.description || '',
      price: product.price != null ? String(product.price) : '',
      category: product.category || 'General', emoji: product.emoji || '🛍️',
      image: product.image || null, type: product.type || 'product',
      campuses: product.campuses?.length ? product.campuses : isNew ? defaults?.campuses || [] : [],
      delivery: product.delivery?.length ? product.delivery : isNew ? defaults?.delivery || [] : [],
    })
  }, [product]) // eslint-disable-line react-hooks/exhaustive-deps

  // Products and services have different delivery options: switching keeps
  // only the ones that still apply.
  const setType = (type) => setForm((f) => ({
    ...f, type, delivery: f.delivery.filter((k) => DELIVERY_OPTIONS[type].some((o) => o.key === k)),
  }))
  const toggleDelivery = (key) => setForm((f) => ({
    ...f, delivery: f.delivery.includes(key) ? f.delivery.filter((k) => k !== key) : [...f.delivery, key],
  }))
  const fee = Number(seller?.deliveryFee) || 0

  const pickPhoto = async () => {
    setError(null)
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { setError('Photo access was denied. Enable it in settings to add a photo.'); return }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true })
    if (result.canceled || !result.assets?.length) return
    setUploading(true)
    try {
      const asset = result.assets[0]
      let uri = asset.uri
      // Downscale before upload: much faster on slow campus links, saves data.
      // Measure the longer edge — a portrait phone photo is ~1080x2400, so
      // testing width alone skipped the resize on most photos people take.
      if (Math.max(asset.width || 0, asset.height || 0) > 1280) {
        const portrait = (asset.height || 0) > (asset.width || 0)
        const ctx = ImageManipulator.manipulate(asset.uri)
        ctx.resize(portrait ? { height: 1280 } : { width: 1280 })
        const img = await ctx.renderAsync()
        const saved = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })
        uri = saved.uri
      }
      const url = await uploadPhoto(uri)
      setForm((f) => ({ ...f, image: url }))
    } catch (e) { setError(e.message) } finally { setUploading(false) }
  }

  const save = async () => {
    setError(null)
    if (!form.name.trim() || form.price === '') { setError('Name and price are required.'); return }
    if (!form.campuses.length) { setError('Choose the campus where buyers can get this.'); return }
    if (!form.delivery.length) { setError(isService ? 'Choose how you provide this service.' : 'Choose how buyers get this: pick-up or delivery.'); return }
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
        <View style={[styles.modalHeader, { marginTop: insets.top }]}>
          <Text style={styles.modalTitle}>{isNew ? 'Add product' : 'Edit product'}</Text>
          <Pressable onPress={onClose}><Text style={styles.close}>✕</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 48 }}>
          <View style={styles.segment}>
            <Pressable onPress={() => setType('product')} style={[styles.segBtn, !isService && styles.segBtnActive]}>
              <Text style={[styles.segTxt, !isService && styles.segTxtActive]}>📦 Product</Text>
            </Pressable>
            <Pressable onPress={() => setType('service')} style={[styles.segBtn, isService && styles.segBtnActive]}>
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
              <Image source={{ uri: photoUrl(form.image) }} style={styles.photo} />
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
          {aiOn ? (
            <Pressable onPress={assist} disabled={aiBusy} style={styles.aiBtn} accessibilityRole="button">
              <Text style={styles.aiBtnTxt}>{aiBusy ? 'Writing…' : 'Write description with AI'}</Text>
            </Pressable>
          ) : null}
          {aiNote ? <Text style={[styles.aiNote, !aiNote.ok && { color: colors.danger }]} accessibilityLiveRegion="polite">{aiNote.text}</Text> : null}
          <Field label="Description" value={form.description} onChangeText={(v) => setForm({ ...form, description: v })} placeholder={isService ? 'One hour, any first-year maths topic' : 'Juicy beef with chips'} multiline style={styles.descBox} />
          <Field label={isService ? 'Price from (USD)' : 'Price (USD)'} value={form.price} onChangeText={(v) => setForm({ ...form, price: v.replace(/[^0-9.]/g, '') })} placeholder="3.50" keyboardType="decimal-pad" />

          <Text style={styles.fieldLabel}>{isService ? 'Which campus?' : 'Which campus can it be found at?'}</Text>
          <View style={styles.catWrap}>
            {form.campuses.map((k) => (
              <Pressable key={k} onPress={() => setForm((f) => ({ ...f, campuses: f.campuses.filter((x) => x !== k) }))} style={[styles.catChip, styles.catChipActive]} accessibilityLabel={`Remove ${k}`}>
                <Text style={[styles.catChipTxt, styles.catChipTxtActive]}>{k}  ✕</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setPicking(true)} style={[styles.catChip, styles.addChip]}>
              <Text style={[styles.catChipTxt, { color: colors.accent }]}>{form.campuses.length ? '+ Another campus' : '+ Choose campus'}</Text>
            </Pressable>
          </View>
          {form.campuses.length ? (
            <Text style={[styles.segHint, { marginTop: -6 }]}>{form.campuses.map((k) => campusName(k, campusList)).join(' · ')}</Text>
          ) : null}

          <Text style={styles.fieldLabel}>{isService ? 'How do you provide it?' : 'How do buyers get it?'}</Text>
          <Text style={[styles.segHint, { marginBottom: space.sm }]}>Tick every way that works for you. Buyers choose one at checkout.</Text>
          {DELIVERY_OPTIONS[form.type].map((o) => {
            const on = form.delivery.includes(o.key)
            return (
              <Pressable key={o.key} onPress={() => toggleDelivery(o.key)} style={[styles.optRow, on && styles.optRowOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <View style={[styles.optBox, on && styles.optBoxOn]}>{on ? <Text style={styles.optTick}>✓</Text> : null}</View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.optLabel}>{o.label}</Text>
                  <Text style={styles.optHint}>
                    {o.hint}{FEE_METHODS.includes(o.key) ? ` · your delivery fee: ${fee ? money(fee) : 'free'} (Settings)` : ''}
                  </Text>
                </View>
              </Pressable>
            )
          })}
          <View style={{ height: space.lg }} />

          <Field label="Category" value={form.category} onChangeText={(v) => setForm({ ...form, category: v })} placeholder="Mains" />
          <Field label="Emoji" value={form.emoji} onChangeText={(v) => setForm({ ...form, emoji: v })} placeholder="🍔" />
          {error ? <Text style={styles.err}>{error}</Text> : null}
          <Button title={isNew ? 'Add product' : 'Save changes'} loading={saving} onPress={save} style={{ marginTop: 8 }} />
        </ScrollView>
      </View>
      <CampusPicker
        visible={picking}
        multi
        allowOther
        selected={form.campuses}
        onChange={(campuses) => setForm((f) => ({ ...f, campuses }))}
        onClose={() => setPicking(false)}
      />
    </Modal>
  )
}

// ── Orders ────────────────────────────────────────────────────────────────
function OrdersPanel() {
  const navigation = useNavigation()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    setError(null)
    try { const { orders } = await api('/me/orders', { auth: true }); setOrders(orders) }
    catch (e) { setError(e.message) }
    finally { setLoading(false); setRefreshing(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const refreshNow = useCallback(() => { setRefreshing(true); load() }, [load])

  const setStatus = async (id, status) => {
    const previous = orders
    setOrders((os) => os.map((o) => (o.id === id ? { ...o, status } : o)))
    try {
      await api(`/me/orders/${id}`, { method: 'PATCH', auth: true, body: { status } })
    } catch (e) {
      // Say why it snapped back, instead of letting the badge flip silently.
      setOrders(previous)
      Alert.alert('Could not update that order', e.message)
    }
  }

  if (loading) return <Center><ActivityIndicator color={colors.ink} size="large" /></Center>

  return (
    <FlatList
      contentContainerStyle={{ padding: 16 }}
      data={orders}
      keyExtractor={(o) => o.id}
      // The panel loads once on mount, so a seller alerted about a new order
      // needs a way to pull the list forward without restarting the app.
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshNow} tintColor={colors.ink} />}
      ListEmptyComponent={error
        ? (
          <View>
            <Text style={[styles.muted, { color: colors.danger }]}>{error}</Text>
            <Pressable onPress={refreshNow} style={{ paddingVertical: 14 }}><Text style={styles.link}>Try again</Text></Pressable>
          </View>
        )
        : <Text style={styles.muted}>No orders yet. Share your shop to get your first sale!</Text>}
      renderItem={({ item }) => {
        const paid = item.status === 'paid'
        const claim = !paid && item.buyerPaid // the buyer tapped "I've paid"
        return (
          <Card style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={styles.itemName}>{item.customer?.name || 'Customer'}</Text>
              <Text style={[styles.badge, paid ? styles.badgePaid : claim ? styles.badgeClaim : styles.badgePending]}>{paid ? 'PAID' : claim ? 'BUYER SAYS PAID' : 'NOT PAID'}</Text>
            </View>
            <Text style={styles.muted}>{item.items?.map((i) => `${i.qty}× ${i.name}`).join(', ')}</Text>
            {item.customer?.phone ? <Text style={styles.muted}>📞 {item.customer.phone}</Text> : null}
            {item.fulfilment || item.customer?.address ? (
              <Text style={styles.muted}>
                {item.fulfilment === 'pickup' ? '🙋 ' : '🚚 '}
                {[item.fulfilment ? deliveryLabel(item.fulfilment) : null, item.customer?.address || null].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            {item.buyerId ? (
              // Ordered in the app, so the buyer has an account to message.
              <Pressable onPress={() => navigation.navigate('Chat', { orderId: item.id, orderRef: item.reference, title: item.customer?.name })} hitSlop={6} style={{ paddingTop: 6 }}>
                <Text style={styles.link}>Message {item.customer?.name ? item.customer.name.split(' ')[0] : 'buyer'} in the app ›</Text>
              </Pressable>
            ) : null}
            {claim ? (
              <View style={styles.claim}>
                <Text style={styles.claimTxt}>
                  Check your own EcoCash for {money(item.total)} before you hand anything over.
                  {item.buyerPaid.code ? ` Their EcoCash code: ${item.buyerPaid.code}` : ' They didn’t add an EcoCash code.'}
                </Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={styles.itemName}>{money(item.total)}</Text>
              <Pressable onPress={() => setStatus(item.id, paid ? 'pending' : 'paid')}>
                <Text style={styles.link}>{paid ? 'Mark unpaid' : claim ? 'It arrived, mark paid ✓' : 'Mark paid ✓'}</Text>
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
  const [confirmingDelete, setConfirmingDelete] = useState(false)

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
      <Field label="Where to find you" value={form.location} onChangeText={(v) => setForm({ ...form, location: v })} placeholder="e.g. Hostel 3, or Chinhoyi town centre" />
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
      <Text style={[styles.segHint, { marginTop: -8 }]}>Charged only when a buyer chooses delivery (on or off campus). Pick-up is free; courier costs are agreed with the buyer. Which campus each item is at is set on the item.</Text>

      <Text style={[styles.section, { marginTop: 16 }]}>Get paid (EcoCash)</Text>
      <Text style={styles.help}>Buyers send money straight to your EcoCash number. Money never touches EarnOnCampus — it goes directly to you.</Text>
      <Field label="EcoCash number" value={form.ecocashNumber} onChangeText={(v) => setForm({ ...form, ecocashNumber: v })} placeholder="077 123 4567" keyboardType="phone-pad" />
      <Field label="Account name (optional)" value={form.ecocashName} onChangeText={(v) => setForm({ ...form, ecocashName: v })} placeholder="e.g. Tendai Moyo" />

      {msg ? <Text style={[styles.muted, { color: msg === 'Saved ✓' ? colors.success : colors.danger }]}>{msg}</Text> : null}
      <Button title="Save" loading={saving} onPress={save} style={{ marginTop: 8 }} />

      <VerificationCard />

      <Text style={[styles.section, { marginTop: 28 }]}>Privacy</Text>
      <Pressable onPress={() => Linking.openURL(PRIVACY_URL).catch(() => Alert.alert('Could not open', PRIVACY_URL))} style={{ paddingVertical: 14 }}>
        <Text style={styles.link}>Privacy policy</Text>
      </Pressable>

      <Text style={[styles.section, { marginTop: 20, color: colors.danger }]}>Danger zone</Text>
      <Text style={styles.help}>
        Deleting your account removes your shop, your listings and your photos for good. Past orders are kept for records but stripped of customer details. This cannot be undone.
      </Text>
      <Button title="Delete my account" variant="danger" onPress={() => setConfirmingDelete(true)} style={{ marginTop: 8 }} />

      <DeleteAccountModal visible={confirmingDelete} onClose={() => setConfirmingDelete(false)} />
    </ScrollView>
  )
}

// ── Identity verification ───────────────────────────────────────────────────
// Students upload their student ID; everyone else a national ID. Sellers can
// trade through the free trial unverified, but the shop hides afterwards, so
// the card states the deadline plainly rather than nagging.
const ID_CHOICES = [
  { key: 'student', label: '🎓 Student ID card' },
  { key: 'national', label: '🪪 National ID card' },
]

function VerificationCard() {
  const { refresh } = useAuth()
  const [info, setInfo] = useState(null)
  const [idType, setIdType] = useState('student')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const load = useCallback(async () => {
    try { setInfo(await api('/me/verification', { auth: true })) } catch (e) { setMsg(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const submit = async () => {
    setMsg(null)
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { setMsg('Photo access was denied. Enable it in settings to upload your ID.'); return }
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 })
    if (picked.canceled || !picked.assets?.length) return
    setBusy(true)
    try {
      const asset = picked.assets[0]
      let uri = asset.uri
      // Keep ID text readable — downscale less aggressively than product photos.
      if (Math.max(asset.width || 0, asset.height || 0) > 1600) {
        const portrait = (asset.height || 0) > (asset.width || 0)
        const ctx = ImageManipulator.manipulate(asset.uri)
        ctx.resize(portrait ? { height: 1600 } : { width: 1600 })
        const img = await ctx.renderAsync()
        const saved = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 })
        uri = saved.uri
      }
      await uploadIdDocument(uri, idType)
      setMsg('Sent ✓ We’ll review it shortly.')
      await load()
      await refresh()
    } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }

  if (!info) return null

  const status = info.status
  const daysLeft = info.trialEndsAt ? Math.ceil((info.trialEndsAt - Date.now()) / 86400000) : null

  if (status === 'verified') {
    return (
      <>
        <Text style={[styles.section, { marginTop: 28 }]}>Verification</Text>
        <Card><Text style={[styles.itemName, { color: colors.success }]}>✓ Verified</Text>
          <Text style={styles.muted}>Your {info.idType === 'student' ? 'student' : 'national'} ID has been approved. Nothing more to do.</Text>
        </Card>
      </>
    )
  }

  return (
    <>
      <Text style={[styles.section, { marginTop: 28 }]}>Verification</Text>
      {status === 'pending' ? (
        <Card>
          <Text style={styles.itemName}>⏳ Under review</Text>
          <Text style={styles.muted}>We’ve got your ID and will check it shortly. You can keep selling in the meantime.</Text>
        </Card>
      ) : (
        <>
          {status === 'rejected' ? (
            <Card style={{ marginBottom: 12 }}>
              <Text style={[styles.itemName, { color: colors.danger }]}>ID not accepted</Text>
              <Text style={styles.muted}>{info.reason || 'Please upload a clearer photo.'}</Text>
            </Card>
          ) : null}
          <Text style={styles.help}>
            Verify who you are so buyers know this shop is real.
            {daysLeft > 0
              ? ` You can sell without it for ${daysLeft} more day${daysLeft === 1 ? '' : 's'}, then your shop hides until you’re verified.`
              : ' Your shop stays hidden until you’re verified.'}
          </Text>
          <View style={styles.catWrap}>
            {ID_CHOICES.map((c) => {
              const active = idType === c.key
              return (
                <Pressable key={c.key} onPress={() => setIdType(c.key)} style={[styles.catChip, active && styles.catChipActive]}>
                  <Text style={[styles.catChipTxt, active && styles.catChipTxtActive]}>{c.label}</Text>
                </Pressable>
              )
            })}
          </View>
          <Text style={styles.help}>
            Students: your student ID card. Everyone else: your national ID. Only EarnOnCampus staff can see it — it is never shown on your shop or to buyers.
          </Text>
          <Button title={status === 'rejected' ? 'Upload a new photo' : 'Upload my ID'} loading={busy} onPress={submit} />
        </>
      )}
      {msg ? <Text style={[styles.muted, { color: msg.endsWith('✓ We’ll review it shortly.') ? colors.success : colors.danger }]}>{msg}</Text> : null}
    </>
  )
}

// Deleting is permanent, so it asks for the password (or, for an account made
// with Google, the email) rather than a single tap.
// Also used from the You tab, where the account may have no shop.
export function DeleteAccountModal({ visible, onClose }) {
  const { seller, logout } = useAuth()
  const insets = useSafeAreaInsets()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const hasShop = Boolean(seller?.hasShop)
  // An account made with Google has no password, so it confirms with its email.
  const usesPassword = seller?.hasPassword !== false

  const confirm = async () => {
    setErr(null); setBusy(true)
    try {
      await api('/me', { method: 'DELETE', auth: true, body: usesPassword ? { password } : { confirm: password } })
      await logout()
      Alert.alert('Account deleted', hasShop ? 'Your account, shop and listings have been removed.' : 'Your account and your details have been removed.')
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.modal}>
        <View style={[styles.modalHeader, { marginTop: insets.top }]}>
          <Text style={styles.modalTitle}>Delete account</Text>
          <Pressable onPress={onClose} hitSlop={12}><Text style={styles.close}>✕</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 48 }}>
          <Text style={styles.help}>
            {hasShop
              ? 'This permanently removes your account, your shop, your listings and your photos. Past orders are kept for records but stripped of personal details. This cannot be undone.'
              : 'This permanently removes your account and your order history. Sellers keep a record of past sales, but without your name or phone number. This cannot be undone.'}
          </Text>
          {usesPassword
            ? <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry />
            : (
              <>
                <Text style={styles.help}>You sign in with Google, so type your email address to confirm: <Text style={{ fontWeight: '700' }}>{seller?.email}</Text></Text>
                <Field label="Your email" value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="you@email.com" />
              </>
            )}
          {err ? <Text style={[styles.muted, { color: colors.danger }]}>{err}</Text> : null}
          <Button title="Delete permanently" variant="danger" loading={busy} onPress={confirm} style={{ marginTop: 8 }} />
          <Button title="Cancel" variant="quiet" onPress={onClose} style={{ marginTop: 8 }} />
        </ScrollView>
      </View>
    </Modal>
  )
}

// What to tell a seller when "Write description with AI" gives nothing back.
// Problems on our side say so, rather than blaming the seller's wording.
const OUR_SIDE = 'The AI helper isn’t working on our side right now. Write the description yourself for now.'
const AI_PROBLEMS = {
  off: 'The AI helper isn’t switched on yet. Write the description yourself for now.',
  key: OUR_SIDE, model: OUR_SIDE, credit: OUR_SIDE, request: OUR_SIDE,
  busy: 'The AI helper is busy. Try again in a minute.',
  unreachable: 'Couldn’t reach the AI helper. Try again in a minute.',
  unavailable: 'Couldn’t reach the AI helper. Try again in a minute.',
  empty: 'Couldn’t write one for that name. Try a clearer name, like “Blue hoodie, size M”.',
  unreadable: 'Couldn’t write one for that name. Try a clearer name, like “Blue hoodie, size M”.',
}

// ── Plan / subscription (seller pays the platform) ──────────────────────────
// Status only. Sellers pay EarnOnCampus outside the app, and Google Play doesn't
// let an app point people to a payment that bypasses Play Billing. So nothing
// here may show the price or say how or where to pay: no price, no EcoCash
// number, no "send proof", no contact button next to the plan. The server
// unlocks shops paid for outside; this page only reports what it says.
function PlanPanel() {
  const { seller } = useAuth()
  const [info, setInfo] = useState(null)

  const load = useCallback(async () => {
    try { setInfo(await api('/me/subscription', { auth: true })) } catch {}
  }, [])
  useEffect(() => { load() }, [load])

  const opWhatsapp = info?.operatorWhatsapp

  const expires = info?.planExpiresAt || seller.planExpiresAt
  const paid = expires && expires > Date.now()
  // Trust the server's answer when we have it: a paid plan is not enough on its
  // own once the trial is over — the seller's ID must be approved too.
  const live = info ? Boolean(info.live) : paid
  const suspended = Boolean(info?.suspended)
  const blockedOnId = paid && !live && !suspended && Boolean(info?.needsVerification)
  const daysLeft = expires ? Math.max(0, Math.ceil((expires - Date.now()) / (24 * 60 * 60 * 1000))) : 0
  const freeUntil = dayLabel(info?.freeUntil) // set while the launch offer covers this shop

  const contactUs = () => {
    if (!opWhatsapp) return
    const shop = `my EarnOnCampus shop "${seller.businessName}" (${seller.email})`
    const msg = suspended ? `Hi, ${shop} has been suspended. Can you tell me why?` : `Hi, I have a question about ${shop}.`
    Linking.openURL(`https://wa.me/${opWhatsapp}?text=${encodeURIComponent(msg)}`).catch(() => {})
  }

  // Suspension is a moderation decision, not a lapsed plan, so it gets its own page.
  if (suspended) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Card>
          <Text style={styles.section}>Your plan</Text>
          <Text style={[styles.bigStatus, { color: colors.danger }]}>Suspended</Text>
          <Text style={styles.muted}>
            EarnOnCampus has hidden your shop, usually after a buyer reported a problem. Message us to sort it out.
          </Text>
          {opWhatsapp ? <Button title="Message EarnOnCampus" variant="quiet" onPress={contactUs} style={{ marginTop: space.md }} /> : null}
        </Card>
      </ScrollView>
    )
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Text style={styles.section}>Your plan</Text>
        <Text style={[styles.bigStatus, { color: live ? colors.success : colors.danger }]}>
          {live
            ? freeUntil ? `Free until ${freeUntil}` : `Active · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
            : blockedOnId ? 'Active · shop hidden' : 'Ended'}
        </Text>
        <Text style={styles.muted}>
          {live
            ? 'Your shop is visible in the marketplace and can take orders.'
            : blockedOnId
              ? 'Your plan is active, but buyers can’t see your shop until your ID is verified. Upload it in Settings → Verification.'
              : 'Your plan has ended, so buyers can’t see your shop. Your products and orders are saved, and you can still buy.'}
        </Text>
      </Card>
    </ScrollView>
  )
}

function Center({ children }) { return <View style={styles.center}>{children}</View> }

const SERIF = 'Fraunces_600SemiBold'
const SERIF_MED = 'Fraunces_500Medium'
const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'
const LABEL = { fontFamily: SANS_SEMI, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' }

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.md },
  shopName: { fontFamily: SERIF, fontSize: 24, letterSpacing: -0.4, color: colors.ink },
  shopLink: { fontFamily: SANS, color: colors.muted, fontSize: 13, marginTop: 2 },
  logout: { ...LABEL, color: colors.muted },
  shareBar: { marginHorizontal: space.xl, marginBottom: space.md, borderRadius: radius.sm, paddingVertical: 13, alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.ink },
  shareTxt: { fontFamily: SANS_SEMI, color: colors.ink, fontSize: 14 },
  tabs: { flexDirection: 'row', paddingHorizontal: space.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  tab: { paddingVertical: space.md, marginRight: space.lg, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.accent },
  tabTxt: { ...LABEL, color: colors.muted },
  tabTxtActive: { color: colors.ink },
  tabBadge: { backgroundColor: colors.accent, borderRadius: radius.pill, minWidth: 18, height: 18, paddingHorizontal: 5, marginLeft: 6, alignItems: 'center', justifyContent: 'center' },
  tabBadgeTxt: { fontFamily: SANS_SEMI, color: colors.onInk, fontSize: 11 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxxl },
  muted: { fontFamily: SANS, color: colors.inkSoft, fontSize: 15, lineHeight: 23 },
  itemName: { fontFamily: SANS_SEMI, color: colors.ink, fontSize: 15 },
  link: { fontFamily: SANS_SEMI, color: colors.accent, fontSize: 14 },
  fieldLabel: { ...LABEL, color: colors.muted, marginBottom: space.sm },
  catWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md },
  catChip: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7, marginRight: space.sm, marginBottom: space.sm, backgroundColor: colors.surface },
  catChipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  catChipTxt: { fontFamily: SANS_MED, color: colors.inkSoft, fontSize: 13 },
  catChipTxtActive: { color: colors.onInk },
  addChip: { borderStyle: 'dashed', borderColor: colors.accent, borderWidth: 1 },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: colors.surface, marginBottom: space.sm },
  optRowOn: { borderColor: colors.ink, borderWidth: 1 },
  optBox: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  optBoxOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  optTick: { color: colors.onInk, fontSize: 13, fontFamily: SANS_SEMI, lineHeight: 15 },
  optLabel: { fontFamily: SANS_MED, color: colors.ink, fontSize: 15 },
  optHint: { fontFamily: SANS, color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 1 },
  fabWrap: { position: 'absolute', left: space.xl, right: space.xl, bottom: space.xl },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xl, paddingVertical: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  modalTitle: { fontFamily: SERIF, fontSize: 21, letterSpacing: -0.2, color: colors.ink },
  close: { fontSize: 18, color: colors.muted },
  segment: { flexDirection: 'row', backgroundColor: colors.accentWash, borderRadius: radius.sm, padding: 4, marginBottom: space.sm },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: radius.xs, alignItems: 'center' },
  segBtnActive: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  segTxt: { fontFamily: SANS_SEMI, color: colors.muted, fontSize: 14 },
  segTxtActive: { color: colors.ink },
  segHint: { fontFamily: SANS, color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: space.lg },
  photoBox: { height: 180, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: colors.accentWash, overflow: 'hidden', marginBottom: space.sm, justifyContent: 'center', alignItems: 'center' },
  photo: { width: '100%', height: '100%' },
  aiBtn: { alignSelf: 'flex-start', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.accent, borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: 14, marginBottom: space.md, marginTop: -2 },
  aiBtnTxt: { fontFamily: SANS_SEMI, color: colors.accent, fontSize: 13 },
  descBox: { minHeight: 72, lineHeight: 22, textAlignVertical: 'top' }, // room for the AI's sentence; grows past 3 lines on the phone
  aiNote: { fontFamily: SANS, color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: -6, marginBottom: space.md },
  photoEmpty: { alignItems: 'center', gap: 6 },
  thumbImg: { width: 46, height: 46, borderRadius: radius.sm, marginRight: space.md, backgroundColor: colors.accentWash },
  locBtn: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.ink, borderRadius: radius.sm, paddingVertical: 12, alignItems: 'center', marginBottom: space.md },
  locBtnTxt: { fontFamily: SANS_SEMI, color: colors.ink, fontSize: 13 },
  photoOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center' },
  err: { fontFamily: SANS, color: colors.danger, marginTop: space.sm },
  section: { fontFamily: SERIF, fontSize: 21, letterSpacing: -0.2, color: colors.ink, marginBottom: space.md },
  help: { fontFamily: SANS, color: colors.muted, fontSize: 13, marginBottom: space.md, lineHeight: 19 },
  badge: { ...LABEL, fontSize: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  badgePaid: { backgroundColor: '#DCFCE7', color: colors.success },
  badgePending: { backgroundColor: '#FEF3C7', color: '#B45309' },
  badgeClaim: { backgroundColor: '#E4E9FB', color: '#2F4699' },
  claim: { backgroundColor: '#F1F4FD', borderRadius: radius.sm, padding: space.md, marginTop: 8 },
  claimTxt: { fontFamily: SANS, fontSize: 14, lineHeight: 20, color: colors.ink },
  stepRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  stepMark: { fontFamily: SANS_SEMI, color: colors.muted, fontSize: 15, width: 24 },
  stepTxt: { fontFamily: SANS, color: colors.ink, fontSize: 14, flex: 1, lineHeight: 20 },
  stepTxtDone: { color: colors.muted, textDecorationLine: 'line-through' },
  bigStatus: { fontFamily: SERIF, fontSize: 22, letterSpacing: -0.3, color: colors.ink, marginBottom: space.xs },
})
