import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Image, Linking, Modal, Pressable, ScrollView, Text, View, StyleSheet } from 'react-native'
import { api } from '../api'
import { Button, Field } from '../ui'
import { colors, radius } from '../theme'

const money = (n) => `$${Number(n).toFixed(2)}`

export default function StoreScreen({ route }) {
  const { slug } = route.params
  const [store, setStore] = useState(null)
  const [error, setError] = useState(null)
  const [cart, setCart] = useState({}) // { productId: qty }
  const [checkoutOpen, setCheckoutOpen] = useState(false)

  useEffect(() => {
    api(`/store/${slug}`).then(setStore).catch((e) => setError(e.message))
  }, [slug])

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

  if (error) return <View style={styles.center}><Text style={{ fontSize: 40 }}>😕</Text><Text style={styles.muted}>{error}</Text></View>
  if (!store) return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        contentContainerStyle={{ padding: 16, paddingBottom: count > 0 ? 96 : 24 }}
        data={store.menu}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Text style={styles.h1}>{store.business.name}</Text>
            {store.business.tagline ? <Text style={styles.sub}>{store.business.tagline}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
              {store.business.location ? <Text style={styles.meta}>📍 {store.business.location}   </Text> : null}
              {store.business.hours ? <Text style={styles.meta}>🕒 {store.business.hours}</Text> : null}
            </View>
            {!store.business.acceptsPayment && (
              <Text style={styles.warn}>⚠ This shop hasn’t finished setting up payments yet.</Text>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={styles.muted}>No items yet.</Text>}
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
              {item.image
                ? <Image source={{ uri: item.image }} style={styles.thumb} />
                : <View style={styles.thumb}><Text style={{ fontSize: 26 }}>{item.emoji || '🛍️'}</Text></View>}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={styles.name}>{item.name}</Text>
                  {isService && <Text style={styles.svcTag}>Service</Text>}
                </View>
                {item.description ? <Text style={styles.desc} numberOfLines={2}>{item.description}</Text> : null}
                <Text style={styles.price}>{isService ? 'from ' : ''}{money(item.price)}</Text>
              </View>
              {isService ? (
                wa
                  ? <Pressable onPress={ask} style={styles.askBtn}><Text style={styles.askTxt}>💬 Ask</Text></Pressable>
                  : <Pressable onPress={() => add(item.id)} style={styles.addBtn}><Text style={styles.addTxt}>Book</Text></Pressable>
              ) : cart[item.id] ? (
                <View style={styles.stepper}>
                  <Pressable onPress={() => remove(item.id)} style={styles.stepBtn}><Text style={styles.stepTxt}>−</Text></Pressable>
                  <Text style={styles.qty}>{cart[item.id]}</Text>
                  <Pressable onPress={() => add(item.id)} style={styles.stepBtn}><Text style={styles.stepTxt}>+</Text></Pressable>
                </View>
              ) : (
                <Pressable onPress={() => add(item.id)} style={styles.addBtn}><Text style={styles.addTxt}>Add</Text></Pressable>
              )}
            </View>
          )
        }}
      />

      {count > 0 && (
        <View style={styles.cartBar}>
          <Text style={styles.cartTxt}>{count} item{count === 1 ? '' : 's'} · {money(total)}</Text>
          <Pressable onPress={() => setCheckoutOpen(true)} style={styles.cartBtn}><Text style={styles.cartBtnTxt}>Checkout →</Text></Pressable>
        </View>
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
    </View>
  )
}

function CheckoutModal({ visible, onClose, slug, store, cart, itemsById, subtotal, deliveryFee, total, onPaid }) {
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '' })
  const [stage, setStage] = useState('form') // form | placing | placed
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
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>{stage === 'placed' ? 'Pay with EcoCash' : 'Your order'}</Text>
          <Pressable onPress={onClose}><Text style={styles.close}>✕</Text></Pressable>
        </View>

        {stage === 'placing' ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.muted, { marginTop: 16 }]}>Placing your order…</Text>
          </View>
        ) : stage === 'placed' ? (
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            <View style={{ alignItems: 'center' }}>
              <Text style={{ fontSize: 48 }}>🛒</Text>
              <Text style={styles.paidTitle}>Order placed!</Text>
            </View>
            {result?.ecocashNumber ? (
              <>
                <Text style={[styles.muted, { textAlign: 'center', marginTop: 8 }]}>
                  Send {money(result.total)} via EcoCash to:
                </Text>
                <View style={styles.ecoBox}>
                  <Text style={styles.ecoNum}>{result.ecocashNumber}</Text>
                  {result.ecocashName ? <Text style={styles.ecoName}>{result.ecocashName}</Text> : null}
                </View>
                <Text style={[styles.muted, { textAlign: 'center' }]}>
                  Dial *151# or use the EcoCash app to send the money to that number.
                </Text>
              </>
            ) : (
              <Text style={[styles.muted, { textAlign: 'center', marginTop: 12 }]}>
                Message the seller on WhatsApp to arrange payment ({money(result?.total || total)}).
              </Text>
            )}
            <Button title="💬 Send order to seller on WhatsApp" variant="green" style={{ marginTop: 20, alignSelf: 'stretch' }}
              onPress={() => result?.whatsappUrl && Linking.openURL(result.whatsappUrl)} />
            <Text style={[styles.secured, { marginTop: 10 }]}>Send proof of payment so they confirm & deliver.</Text>
            <Button title="Done" variant="outline" style={{ marginTop: 14, alignSelf: 'stretch' }} onPress={onPaid} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {Object.entries(cart).map(([id, qty]) => {
              const p = itemsById[id]
              return (
                <View key={id} style={styles.lineRow}>
                  <Text style={styles.lineName}>{qty} × {p?.name}</Text>
                  <Text style={styles.linePrice}>{money((p?.price || 0) * qty)}</Text>
                </View>
              )
            })}
            <View style={styles.divider} />
            <Field label="Full name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Tendai Moyo" />
            <Field label="Phone number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} placeholder="077 123 4567" keyboardType="phone-pad" />
            <Field label="Delivery address (optional)" value={form.address} onChangeText={(v) => setForm({ ...form, address: v })} placeholder="123 Samora Machel Ave" />
            <Field label="Note (optional)" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} placeholder="No chilli please" />

            <View style={styles.divider} />
            <SummaryRow label="Subtotal" value={money(subtotal)} />
            {deliveryFee > 0 && <SummaryRow label="Delivery" value={money(deliveryFee)} />}
            <SummaryRow label="Total" value={money(total)} bold />
            {error ? <Text style={styles.err}>{error}</Text> : null}
            <Button title={`Place order · ${money(total)}`} style={{ marginTop: 16 }} onPress={placeOrder} />
            <Text style={styles.secured}>Pay by EcoCash after placing your order.</Text>
          </ScrollView>
        )}
      </View>
    </Modal>
  )
}

function SummaryRow({ label, value, bold }) {
  return (
    <View style={styles.sumRow}>
      <Text style={[styles.sumLabel, bold && { color: colors.heading, fontWeight: '700', fontSize: 16 }]}>{label}</Text>
      <Text style={[styles.sumLabel, bold && { color: colors.heading, fontWeight: '700', fontSize: 16 }]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  muted: { color: colors.muted, marginTop: 8, textAlign: 'center' },
  h1: { fontSize: 26, fontWeight: '800', color: colors.heading },
  sub: { color: colors.muted, marginTop: 4 },
  meta: { color: colors.muted, fontSize: 13 },
  warn: { color: colors.danger, marginTop: 8, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, marginBottom: 10 },
  thumb: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  name: { fontWeight: '700', color: colors.heading, fontSize: 15 },
  desc: { color: colors.muted, fontSize: 13, marginTop: 2 },
  price: { color: colors.heading, fontWeight: '700', marginTop: 4 },
  addBtn: { backgroundColor: colors.primary, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill },
  addTxt: { color: '#fff', fontWeight: '600' },
  askBtn: { backgroundColor: colors.green, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill },
  askTxt: { color: '#fff', fontWeight: '600' },
  svcTag: { fontSize: 10, fontWeight: '800', color: colors.primaryDark, backgroundColor: colors.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden', marginLeft: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 18, color: colors.text },
  qty: { width: 28, textAlign: 'center', fontWeight: '600' },
  cartBar: { position: 'absolute', left: 16, right: 16, bottom: 16, backgroundColor: colors.heading, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 6, paddingVertical: 6 },
  cartTxt: { color: '#fff', fontWeight: '600' },
  cartBtn: { backgroundColor: colors.primary, paddingHorizontal: 18, paddingVertical: 12, borderRadius: radius.pill },
  cartBtnTxt: { color: '#fff', fontWeight: '700' },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: 18, fontWeight: '700', color: colors.heading },
  close: { fontSize: 20, color: colors.muted },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  lineName: { color: colors.text },
  linePrice: { color: colors.text, fontWeight: '600' },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 14 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  sumLabel: { color: colors.muted },
  err: { color: colors.danger, marginTop: 10 },
  secured: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: 10 },
  paidTitle: { fontSize: 22, fontWeight: '800', color: colors.heading, marginTop: 12 },
  ecoBox: { backgroundColor: colors.accentSoft, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingVertical: 18, alignItems: 'center', marginVertical: 14 },
  ecoNum: { fontSize: 28, fontWeight: '800', color: colors.heading, letterSpacing: 1 },
  ecoName: { color: colors.muted, marginTop: 4 },
})
