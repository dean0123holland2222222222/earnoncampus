import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Pressable, ScrollView, View, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { Button, Field, Text, Divider } from '../ui'
import { colors, space, radius } from '../theme'

const money = (n) => `$${Number(n).toFixed(2)}`

// Plenty of cheap Android handsets have no WhatsApp installed. openURL rejects
// there, and unhandled that leaves the buyer tapping a button that does nothing.
async function openWhatsapp(url) {
  try {
    await Linking.openURL(url)
  } catch {
    Alert.alert('WhatsApp not available', 'Your order is saved. Install WhatsApp, or contact the seller directly to confirm it.')
  }
}

export default function StoreScreen({ route }) {
  const { slug } = route.params
  const [store, setStore] = useState(null)
  const [error, setError] = useState(null)
  const [cart, setCart] = useState({})
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [reporting, setReporting] = useState(false)

  const loadStore = useCallback(() => {
    setError(null)
    api(`/store/${slug}`).then(setStore).catch((e) => setError(e.message))
  }, [slug])

  useEffect(() => { loadStore() }, [loadStore])

  const add = (id) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }))
  const remove = (id) => setCart((c) => {
    const n = (c[id] || 0) - 1
    const next = { ...c }
    if (n <= 0) delete next[id]; else next[id] = n
    return next
  })

  const itemsById = useMemo(() => Object.fromEntries((store?.menu || []).map((m) => [m.id, m])), [store])
  const count = Object.values(cart).reduce((a, b) => a + b, 0)
  const subtotal = Object.entries(cart).reduce((s, [id, q]) => s + (itemsById[id]?.price || 0) * q, 0)
  const deliveryFee = Number(store?.business?.deliveryFee) || 0
  const total = subtotal + deliveryFee

  if (error) {
    return (
      <View style={styles.center}>
        <Text variant="serifSm" center color={colors.muted}>{error}</Text>
        <Button title="Try again" variant="quiet" style={{ marginTop: space.lg }} onPress={loadStore} />
      </View>
    )
  }
  if (!store) return <View style={styles.center}><ActivityIndicator color={colors.ink} /></View>

  const meta = [store.business.location, store.business.hours].filter(Boolean).join('  ·  ')

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        contentContainerStyle={{ paddingBottom: count > 0 ? 112 : space.xxl }}
        data={store.menu}
        keyExtractor={(p) => p.id}
        ItemSeparatorComponent={Divider}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text variant="title">{store.business.name}</Text>
            {store.business.tagline ? <Text variant="body" style={{ marginTop: space.xs }}>{store.business.tagline}</Text> : null}
            {meta ? <Text variant="caption" style={{ marginTop: space.sm }}>{meta}</Text> : null}
            {!store.business.acceptsPayment && (
              <Text variant="caption" color={colors.danger} style={{ marginTop: space.sm }}>This shop hasn’t finished setting up payments yet.</Text>
            )}
          </View>
        }
        ListEmptyComponent={<View style={styles.center}><Text variant="serifSm" center color={colors.muted}>No items yet.</Text></View>}
        ListFooterComponent={
          <Pressable onPress={() => setReporting(true)} style={styles.reportRow} hitSlop={8}>
            <Text variant="caption" center color={colors.muted}>Something wrong with this shop? Report it</Text>
          </Pressable>
        }
        renderItem={({ item }) => {
          const isService = item.type === 'service'
          const wa = store.business.whatsapp
          const ask = () => {
            if (!wa) return
            const msg = `Hi! I'm interested in "${item.name}" on your ${store.business.name} shop (EarnOnCampus). Is it available?`
            Linking.openURL(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`)
          }
          return (
            <View style={styles.row}>
              {item.image ? <Image source={{ uri: item.image }} style={styles.thumb} /> : null}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text variant="bodyStrong" style={{ flexShrink: 1 }}>{item.name}</Text>
                  {isService && <Text variant="label" style={{ color: colors.muted, marginLeft: space.sm }}>Service</Text>}
                </View>
                {item.description ? <Text variant="caption" numberOfLines={2} style={{ marginTop: 2 }}>{item.description}</Text> : null}
                <Text variant="price" style={{ marginTop: space.sm }}>{isService ? 'from ' : ''}{money(item.price)}</Text>
              </View>
              <View style={{ marginLeft: space.lg }}>
                {isService ? (
                  // A service is priced "from $X", so it must never go through
                  // checkout at that figure — the buyer would be told to send
                  // $5 for a job the seller charges $15 for. Services are always
                  // an enquiry; the price is agreed between the two of them.
                  wa ? <MiniBtn label="Ask" tone="quiet" onPress={ask} />
                    : <Text variant="caption" color={colors.muted} style={{ maxWidth: 96, textAlign: 'right' }}>Ask the shop to book</Text>
                ) : cart[item.id] ? (
                  <View style={styles.stepper}>
                    <Pressable onPress={() => remove(item.id)} style={styles.step} hitSlop={6}><Text variant="body" color={colors.ink}>−</Text></Pressable>
                    <Text variant="bodyStrong" style={{ width: 26, textAlign: 'center' }}>{cart[item.id]}</Text>
                    <Pressable onPress={() => add(item.id)} style={styles.step} hitSlop={6}><Text variant="body" color={colors.ink}>+</Text></Pressable>
                  </View>
                ) : (
                  <MiniBtn label="Add" onPress={() => add(item.id)} />
                )}
              </View>
            </View>
          )
        }}
      />

      {count > 0 && (
        <Pressable style={styles.cartBar} onPress={() => setCheckoutOpen(true)}>
          <Text variant="bodyStrong" color={colors.onInk}>{count} item{count === 1 ? '' : 's'}  ·  {money(total)}</Text>
          <Text variant="button" color={colors.onInk}>Checkout →</Text>
        </Pressable>
      )}

      <CheckoutModal
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        slug={slug}
        store={store}
        cart={cart}
        itemsById={itemsById}
        subtotal={subtotal}
        deliveryFee={deliveryFee}
        total={total}
        onPaid={() => { setCart({}); setCheckoutOpen(false) }}
      />

      <ReportModal visible={reporting} slug={slug} shopName={store.business.name} onClose={() => setReporting(false)} />
    </View>
  )
}

// Buyers need a way to flag a shop: it's what Google Play expects of any app
// hosting listings people write themselves, and it's the backstop for anything
// the automatic check lets through.
const REPORT_REASONS = [
  { key: 'scam', label: 'Scam or fraud' },
  { key: 'not-as-described', label: 'Not as described' },
  { key: 'offensive', label: 'Offensive content' },
  { key: 'illegal', label: 'Illegal items' },
  { key: 'other', label: 'Something else' },
]

function ReportModal({ visible, slug, shopName, onClose }) {
  const insets = useSafeAreaInsets()
  const [reason, setReason] = useState('scam')
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [sent, setSent] = useState(false)

  const submit = async () => {
    setErr(null); setBusy(true)
    try {
      await api('/report', { method: 'POST', body: { slug, reason, detail } })
      setSent(true)
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const close = () => { setSent(false); setDetail(''); setReason('scam'); setErr(null); onClose() }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xxl }}>
          {sent ? (
            <>
              <Text variant="title" center>Thank you.</Text>
              <Text variant="body" center style={{ marginTop: space.md }}>
                We've received your report about {shopName} and will look into it.
              </Text>
              <Button title="Done" style={{ marginTop: space.xl }} onPress={close} />
            </>
          ) : (
            <>
              <Text variant="title">Report {shopName}</Text>
              <Text variant="caption" style={{ marginTop: space.sm }}>Tell us what's wrong. Reports are private and reviewed by EarnOnCampus.</Text>
              <View style={{ marginTop: space.lg }}>
                {REPORT_REASONS.map((r) => (
                  <Pressable key={r.key} onPress={() => setReason(r.key)} style={[styles.reasonRow, reason === r.key && styles.reasonRowActive]}>
                    <Text variant="body" color={reason === r.key ? colors.onInk : colors.ink}>{r.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Field label="Anything else? (optional)" value={detail} onChangeText={setDetail} multiline placeholder="What happened?" />
              {err ? <Text variant="caption" color={colors.danger}>{err}</Text> : null}
              <Button title="Send report" loading={busy} style={{ marginTop: space.md }} onPress={submit} />
              <Button title="Cancel" variant="quiet" style={{ marginTop: space.sm }} onPress={close} />
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}

function MiniBtn({ label, onPress, tone = 'ink' }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.mini, tone === 'ink' ? styles.miniInk : styles.miniQuiet, pressed && { opacity: 0.55 }]}>
      <Text variant="button" style={{ fontSize: 13, color: tone === 'ink' ? colors.onInk : colors.ink }}>{label}</Text>
    </Pressable>
  )
}

function CheckoutModal({ visible, onClose, slug, store, cart, itemsById, subtotal, deliveryFee, total, onPaid }) {
  const insets = useSafeAreaInsets()
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '' })
  const [stage, setStage] = useState('form')
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)

  useEffect(() => { if (visible) { setStage('form'); setError(null); setResult(null) } }, [visible])

  const placeOrder = async () => {
    setError(null)
    if (!form.name.trim() || !form.phone.trim()) { setError('Please enter your name and phone number.'); return }
    setStage('placing')
    try {
      const items = Object.entries(cart).map(([id, qty]) => ({ id, qty }))
      const data = await api(`/store/${slug}/order`, { method: 'POST', body: { items, customer: form } })
      setResult(data)
      setStage('placed')
    } catch (e) {
      setError(e.message); setStage('form')
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={styles.modal}>
        <View style={[styles.modalHeader, { marginTop: insets.top }]}>
          <Text variant="heading">{stage === 'placed' ? 'Pay with EcoCash' : 'Your order'}</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text variant="body" color={colors.muted} style={{ fontSize: 18 }}>✕</Text></Pressable>
        </View>

        {stage === 'placing' ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.ink} />
            <Text variant="caption" style={{ marginTop: space.md }}>Placing your order…</Text>
          </View>
        ) : stage === 'placed' ? (
          <ScrollView contentContainerStyle={{ padding: space.xl, paddingBottom: insets.bottom + space.xxl }}>
            <Text variant="title" center>Order placed.</Text>
            {result?.ecocashNumber ? (
              <>
                <Text variant="body" center style={{ marginTop: space.sm }}>Send {money(result.total)} via EcoCash to</Text>
                <View style={styles.ecoBlock}>
                  <Text variant="display" center style={{ fontSize: 34, letterSpacing: 0.5 }}>{result.ecocashNumber}</Text>
                  {result.ecocashName ? <Text variant="caption" center style={{ marginTop: space.xs }}>{result.ecocashName}</Text> : null}
                </View>
                <Text variant="caption" center>Dial *151# or use the EcoCash app to send the money.</Text>
              </>
            ) : (
              <Text variant="body" center style={{ marginTop: space.md }}>
                Message the seller on WhatsApp to arrange payment ({money(result?.total || total)}).
              </Text>
            )}
            {result?.whatsappUrl ? (
              <Button title="Send order on WhatsApp" variant="success" style={{ marginTop: space.xl }}
                onPress={() => openWhatsapp(result.whatsappUrl)} />
            ) : (
              <Text variant="body" center style={{ marginTop: space.xl }}>
                Your order is saved (ref {result?.reference}). This shop has no WhatsApp number yet — keep this reference and contact them directly.
              </Text>
            )}
            <Text variant="caption" center style={{ marginTop: space.sm }}>Send proof of payment so they confirm &amp; deliver.</Text>
            <Button title="Done" variant="quiet" style={{ marginTop: space.md }} onPress={onPaid} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: space.xl, paddingBottom: insets.bottom + space.xxl }}>
            {Object.entries(cart).map(([id, qty]) => {
              const p = itemsById[id]
              return (
                <View key={id} style={styles.lineRow}>
                  <Text variant="body" color={colors.ink} style={{ flex: 1 }}>{qty} × {p?.name}</Text>
                  <Text variant="price">{money((p?.price || 0) * qty)}</Text>
                </View>
              )
            })}
            <Divider style={{ marginVertical: space.lg }} />
            <Field label="Full name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Tendai Moyo" />
            <Field label="Phone number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} placeholder="077 123 4567" keyboardType="phone-pad" />
            <Field label="Delivery address (optional)" value={form.address} onChangeText={(v) => setForm({ ...form, address: v })} placeholder="123 Samora Machel Ave" />
            <Field label="Note (optional)" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} placeholder="No chilli please" />
            <Divider style={{ marginVertical: space.lg }} />
            <SummaryRow label="Subtotal" value={money(subtotal)} />
            {deliveryFee > 0 && <SummaryRow label="Delivery" value={money(deliveryFee)} />}
            <SummaryRow label="Total" value={money(total)} bold />
            {error ? <Text variant="caption" color={colors.danger} style={{ marginTop: space.md }}>{error}</Text> : null}
            <Button title={`Place order · ${money(total)}`} style={{ marginTop: space.lg }} onPress={placeOrder} />
            <Text variant="caption" center style={{ marginTop: space.sm }}>Pay by EcoCash after placing your order.</Text>
          </ScrollView>
        )}
      </View>
    </Modal>
  )
}

function SummaryRow({ label, value, bold }) {
  return (
    <View style={styles.sumRow}>
      <Text variant={bold ? 'bodyStrong' : 'body'}>{label}</Text>
      <Text variant={bold ? 'price' : 'body'}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxxl, backgroundColor: colors.bg, minHeight: 220 },
  reportRow: { paddingVertical: space.xl, paddingHorizontal: space.xl },
  reasonRow: { paddingVertical: space.md, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, marginBottom: space.sm },
  reasonRowActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  header: { paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.lg, paddingHorizontal: space.xl },
  thumb: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.accentWash, marginRight: space.lg },
  mini: { paddingHorizontal: space.md, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  miniInk: { backgroundColor: colors.ink },
  miniQuiet: { borderWidth: 1, borderColor: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 34, height: 34, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  cartBar: { position: 'absolute', left: space.xl, right: space.xl, bottom: space.xl, backgroundColor: colors.ink, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, height: 54 },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xl, paddingVertical: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.xs },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  ecoBlock: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingVertical: space.xl, marginVertical: space.lg, alignItems: 'center' },
})
