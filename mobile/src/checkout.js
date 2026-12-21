import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from './api'
import { useAuth } from './auth'
import { saveRecentOrder } from './cart'
import { Appear, Bump } from './motion'
import { PayBody, payTitle, Steps } from './pay'
import { Button, Field, SheetHeader, useKeyboardOpen } from './ui'
import { ADDRESS_METHODS, DELIVERY_OPTIONS, FEE_METHODS, deliveryCost, deliveryLabel } from './campuses'
import { colors, radius, space } from './theme'

const money = (n) => `$${Number(n).toFixed(2)}`
const ME_KEY = 'eoc_me' // buyer's name/phone/address, remembered for next time

// The ways this order can reach the buyer: those every item offers, or — if
// the items have nothing in common — any of them (the seller sorts it out).
// Empty for older listings without delivery options.
function waysToGet(lines) {
  const sets = lines.map((l) => l.delivery || []).filter((d) => d.length)
  if (!sets.length) return []
  const common = sets.reduce((acc, d) => acc.filter((k) => d.includes(k)))
  const pool = common.length ? common : [...new Set(sets.flat())]
  return DELIVERY_OPTIONS.product.filter((o) => pool.includes(o.key))
}

const ADDRESS_HINT = {
  campus: 'Hostel and room, or a lecture room',
  town: 'Street address or a landmark',
  courier: 'Town, and which courier or bus to send it with',
}

// Checkout for ONE shop. `checkout` is a snapshot taken when it opened —
// { slug, shopName, deliveryFee, lines: [{ id, name, price, qty }] } — so the
// payment page stays on screen after that shop's items leave the cart.
export function CheckoutModal({ checkout, onClose, onPlaced, onMessage }) {
  const insets = useSafeAreaInsets()
  const keyboardOpen = useKeyboardOpen()
  const { seller, refresh } = useAuth()
  const visible = Boolean(checkout)
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '' })
  const [method, setMethod] = useState(null) // how the buyer gets it
  const [editing, setEditing] = useState(false) // name and phone: one line until you change them
  const [noting, setNoting] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState(null)
  const [placed, setPlaced] = useState(null) // the order, once it's in

  // Name and phone come from the account (the server saves the phone used at
  // each checkout); the delivery spot is only remembered on this phone.
  useEffect(() => {
    if (!visible) return
    setPlacing(false); setError(null); setPlaced(null); setNoting(false); setEditing(false)
    const ways = waysToGet(checkout?.lines || [])
    setMethod(ways.length === 1 ? ways[0].key : null) // one way: nothing to choose
    const fill = (me) => {
      const next = { name: seller?.name || me.name || '', phone: seller?.phone || me.phone || '', address: me.address || '', note: '' }
      setForm(next)
      setEditing(!next.name.trim() || !next.phone.trim())
    }
    AsyncStorage.getItem(ME_KEY).then((raw) => fill(raw ? JSON.parse(raw) : {})).catch(() => fill({}))
  }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!checkout) return null
  const set = (key) => (v) => { setForm((f) => ({ ...f, [key]: v })); setError(null) }
  const count = checkout.lines.reduce((n, l) => n + l.qty, 0)
  const subtotal = checkout.lines.reduce((s, l) => s + l.price * l.qty, 0)
  const ways = waysToGet(checkout.lines)
  const shopFee = Number(checkout.deliveryFee) || 0
  // Older listings (no options) pay the shop's fee as before.
  const fee = ways.length ? (FEE_METHODS.includes(method) ? shopFee : 0) : shopFee
  const total = subtotal + fee
  const needsAddress = ways.length > 0 && ADDRESS_METHODS.includes(method)

  const placeOrder = async () => {
    if (ways.length && !method) { setError('Choose how you want to get your order.'); return }
    if (needsAddress && !form.address.trim()) { setError('Tell the seller where to deliver.'); return }
    if (!form.name.trim() || !form.phone.trim()) { setEditing(true); setError('Add your name and phone number.'); return }
    setError(null); setPlacing(true)
    try {
      const data = await api(`/store/${checkout.slug}/order`, {
        method: 'POST',
        auth: true, // ties the order to the account → "Your orders" in the You tab
        body: {
          items: checkout.lines.map((l) => ({ id: l.id, qty: l.qty })),
          // Pick-up needs no address: don't send one the buyer typed earlier.
          customer: ways.length && !needsAddress ? { ...form, address: '' } : form,
          fulfilment: ways.length ? method : undefined,
        },
      })
      AsyncStorage.setItem(ME_KEY, JSON.stringify({ name: form.name, phone: form.phone, address: form.address })).catch(() => {})
      refresh() // pick up the phone number the server just saved
      const order = { ...data, status: 'pending', shopName: checkout.shopName, slug: checkout.slug }
      await saveRecentOrder(order)
      setPlaced(order)
      onPlaced?.(checkout.slug)
    } catch (e) {
      setError(e.message)
    } finally {
      setPlacing(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={styles.modal}>
        <SheetHeader title={placed ? payTitle(placed) : 'Checkout'} subtitle={checkout.shopName} onClose={onClose} />

        {placed ? (
          <PayBody
            order={placed}
            justPlaced
            onClose={onClose}
            onChanged={setPlaced}
            onMessage={placed.id && onMessage ? () => { onClose(); onMessage(placed) } : undefined}
          />
        ) : (
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <Steps at={0} />
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">
              {ways.length ? (
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>How do you want it?</Text>
                  {ways.map((o) => {
                    const on = method === o.key
                    return (
                      <Pressable key={o.key} onPress={() => { setMethod(o.key); setError(null) }} style={[styles.way, on && styles.wayOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                        <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.dot} /> : null}</View>
                        <Text style={[styles.body, { flex: 1 }]}>{deliveryLabel(o.key)}</Text>
                        <Text style={styles.muted}>{o.key === 'courier' ? 'agree cost' : deliveryCost(o.key, shopFee)}</Text>
                      </Pressable>
                    )
                  })}
                  {needsAddress ? (
                    <Appear key={method} style={{ marginTop: space.lg, marginBottom: -space.sm }}>
                      <Field label="Where to deliver" value={form.address} onChangeText={set('address')} placeholder={ADDRESS_HINT[method]} maxLength={200} />
                    </Appear>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={[styles.sectionTitle, { flex: 1 }]}>Your details</Text>
                  {!editing ? <Text style={styles.link} onPress={() => setEditing(true)}>Change</Text> : null}
                </View>
                {editing ? (
                  <View style={{ marginTop: space.md }}>
                    <Field label="Full name" value={form.name} onChangeText={set('name')} placeholder="Tendai Moyo" maxLength={80} autoCapitalize="words" />
                    <Field label="Phone number" value={form.phone} onChangeText={set('phone')} placeholder="077 123 4567" keyboardType="phone-pad" maxLength={30} />
                  </View>
                ) : (
                  <Text style={[styles.body, { marginTop: 2 }]}>{form.name} · {form.phone}</Text>
                )}
                {!ways.length ? (
                  <View style={{ marginTop: editing ? 0 : space.md }}>
                    <Field label="Where to deliver (optional)" value={form.address} onChangeText={set('address')} placeholder="Res block and room, or a meet-up spot" maxLength={200} />
                  </View>
                ) : null}
                {noting ? (
                  <View style={{ marginTop: editing ? 0 : space.md, marginBottom: -space.sm }}>
                    <Field label="Note for the seller" value={form.note} onChangeText={set('note')} placeholder="No chilli please" maxLength={300} autoFocus />
                  </View>
                ) : (
                  <Text style={[styles.link, { marginTop: 6 }]} onPress={() => setNoting(true)}>+ Add a note for the seller</Text>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{count} item{count === 1 ? '' : 's'}</Text>
                {checkout.lines.map((l) => (
                  <View key={l.id} style={styles.sumRow}>
                    <Text style={[styles.body, { flex: 1 }]} numberOfLines={2}>{l.qty} × {l.name}</Text>
                    <Text style={styles.body}>{money(l.price * l.qty)}</Text>
                  </View>
                ))}
                {fee > 0 ? <View style={styles.sumRow}><Text style={styles.body}>Delivery</Text><Text style={styles.body}>{money(fee)}</Text></View> : null}
                {method === 'courier' ? <View style={styles.sumRow}><Text style={styles.body}>Courier</Text><Text style={styles.muted}>agree with the seller</Text></View> : null}
              </View>
            </ScrollView>

            {/* Always on screen, so the total and the button are never a scroll away. */}
            <View style={[styles.foot, { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + space.md }]}>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <View style={styles.footRow}>
                <View>
                  <Text style={styles.muted}>Total</Text>
                  <Bump value={total} from={1.12} style={{ transformOrigin: 'left center' }}><Text style={styles.total}>{money(total)}</Text></Bump>
                </View>
                <Button title="Place order" variant="buy" loading={placing} style={styles.placeBtn} onPress={placeOrder} />
              </View>
              {!keyboardOpen ? <Text style={[styles.muted, styles.footNote]}>Next: pay {checkout.shopName} directly by EcoCash.</Text> : null}
            </View>
          </KeyboardAvoidingView>
        )}
      </View>
    </Modal>
  )
}

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: colors.page },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'center' },
  body: { fontFamily: SANS, fontSize: 15, lineHeight: 22, color: colors.ink },
  muted: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  link: { fontFamily: SANS_MED, fontSize: 14, lineHeight: 24, color: colors.link },
  sectionTitle: { fontFamily: SANS_SEMI, fontSize: 16, lineHeight: 22, color: colors.ink },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, gap: space.md },
  way: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.rule, marginTop: space.sm },
  wayOn: { borderColor: colors.ink, backgroundColor: '#FFFCF5' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.ink },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.ink },
  foot: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, paddingHorizontal: space.lg, paddingTop: space.md },
  footRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  total: { fontFamily: SANS_SEMI, fontSize: 22, lineHeight: 28, color: colors.ink },
  placeBtn: { flex: 1, borderRadius: radius.pill, height: 50 },
  footNote: { textAlign: 'center', marginTop: space.sm },
  error: { fontFamily: SANS_MED, fontSize: 14, lineHeight: 20, color: colors.danger, marginBottom: space.sm },
})
