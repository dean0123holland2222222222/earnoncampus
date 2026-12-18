import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from './api'
import { useAuth } from './auth'
import { saveRecentOrder } from './cart'
import { openWhatsapp } from './store-ui'
import { Button, Field } from './ui'
import { colors, radius, space } from './theme'

const money = (n) => `$${Number(n).toFixed(2)}`
const ME_KEY = 'eoc_me' // buyer's name/phone/address, remembered for next time

// Checkout for ONE shop. `checkout` is a snapshot taken when it opened —
// { slug, shopName, deliveryFee, lines: [{ id, name, price, qty }] } — so the
// confirmation stays on screen after that shop's items leave the cart.
export function CheckoutModal({ checkout, onClose, onPlaced }) {
  const insets = useSafeAreaInsets()
  const { seller, refresh } = useAuth()
  const visible = Boolean(checkout)
  const [form, setForm] = useState({ name: '', phone: '', address: '', note: '' })
  const [stage, setStage] = useState('form')
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)

  // Name and phone come from the account (the server saves the phone used at
  // each checkout); the delivery spot is only remembered on this phone.
  useEffect(() => {
    if (!visible) return
    setStage('form'); setError(null); setResult(null)
    AsyncStorage.getItem(ME_KEY)
      .then((raw) => {
        const me = raw ? JSON.parse(raw) : {}
        setForm({ name: seller?.name || me.name || '', phone: seller?.phone || me.phone || '', address: me.address || '', note: '' })
      })
      .catch(() => {})
  }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!checkout) return null
  const subtotal = checkout.lines.reduce((s, l) => s + l.price * l.qty, 0)
  const fee = Number(checkout.deliveryFee) || 0
  const total = subtotal + fee

  const placeOrder = async () => {
    setError(null)
    if (!form.name.trim() || !form.phone.trim()) { setError('Please enter your name and phone number.'); return }
    setStage('placing')
    try {
      const data = await api(`/store/${checkout.slug}/order`, {
        method: 'POST',
        auth: true, // ties the order to the account → "Your orders" in the You tab
        body: { items: checkout.lines.map((l) => ({ id: l.id, qty: l.qty })), customer: form },
      })
      AsyncStorage.setItem(ME_KEY, JSON.stringify({ name: form.name, phone: form.phone, address: form.address })).catch(() => {})
      refresh() // pick up the phone number the server just saved
      await saveRecentOrder({ ...data, shopName: checkout.shopName })
      setResult(data)
      setStage('placed')
      onPlaced?.(checkout.slug)
    } catch (e) {
      setError(e.message); setStage('form')
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={styles.modal}>
        <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
          <Text style={styles.headerTitle}>{stage === 'placed' ? 'Order placed' : `Checkout · ${checkout.shopName}`}</Text>
          <Pressable onPress={onClose} hitSlop={12}><Text style={styles.close}>✕</Text></Pressable>
        </View>

        {stage === 'placing' ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.ink} />
            <Text style={styles.muted}>Placing your order…</Text>
          </View>
        ) : stage === 'placed' ? (
          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xxl }}>
            <View style={styles.card}>
              <Text style={styles.done}>✓ Order placed</Text>
              <Text style={[styles.muted, { textAlign: 'center' }]}>{checkout.shopName} · ref {result?.reference}</Text>
              {result?.ecocashNumber ? (
                <>
                  <Text style={[styles.body, { textAlign: 'center', marginTop: space.lg }]}>Now send {money(result.total)} by EcoCash to</Text>
                  <View style={styles.eco}>
                    <Text style={styles.ecoNum}>{result.ecocashNumber}</Text>
                    {result.ecocashName ? <Text style={styles.muted}>{result.ecocashName}</Text> : null}
                    <Text style={[styles.muted, { marginTop: 4 }]}>Dial *151# or use the EcoCash app.</Text>
                  </View>
                </>
              ) : (
                <Text style={[styles.body, { textAlign: 'center', marginTop: space.lg }]}>
                  Message the seller on WhatsApp to arrange payment ({money(result?.total || total)}).
                </Text>
              )}
              {result?.whatsappUrl ? (
                <Button title="Send order on WhatsApp" variant="success" style={{ borderRadius: radius.pill }}
                  onPress={() => openWhatsapp(result.whatsappUrl, 'Your order is saved. Install WhatsApp, or contact the seller directly to confirm it.')} />
              ) : (
                <Text style={[styles.body, { textAlign: 'center' }]}>This shop has no WhatsApp number yet — keep your reference and contact them directly.</Text>
              )}
              <Text style={[styles.muted, { textAlign: 'center', marginTop: space.sm }]}>Send proof of payment on WhatsApp so they confirm and deliver.</Text>
              <Text style={[styles.muted, { textAlign: 'center', marginTop: space.sm }]}>You can find this order any time under You → Your orders.</Text>
            </View>
            <Button title="Done" variant="plain" style={{ marginTop: space.md, borderRadius: radius.pill }} onPress={onClose} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
            <View style={styles.card}>
              {checkout.lines.map((l) => (
                <View key={l.id} style={styles.sumRow}>
                  <Text style={[styles.body, { flex: 1 }]}>{l.qty} × {l.name}</Text>
                  <Text style={styles.body}>{money(l.price * l.qty)}</Text>
                </View>
              ))}
              {fee > 0 ? <View style={styles.sumRow}><Text style={styles.body}>Delivery</Text><Text style={styles.body}>{money(fee)}</Text></View> : null}
              <View style={[styles.sumRow, styles.totalRow]}><Text style={styles.total}>Total</Text><Text style={styles.total}>{money(total)}</Text></View>
            </View>

            <View style={[styles.card, { marginTop: space.md }]}>
              <Text style={styles.sectionTitle}>Your details</Text>
              <Text style={[styles.muted, { marginBottom: space.md }]}>Sent to the seller so they can deliver or arrange pickup.</Text>
              <Field label="Full name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Tendai Moyo" maxLength={80} />
              <Field label="Phone number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} placeholder="077 123 4567" keyboardType="phone-pad" maxLength={30} />
              <Field label="Where to deliver (optional)" value={form.address} onChangeText={(v) => setForm({ ...form, address: v })} placeholder="Res block and room, or a meet-up spot" maxLength={200} />
              <Field label="Note for the seller (optional)" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} placeholder="No chilli please" maxLength={300} />
              {error ? <Text style={[styles.muted, { color: colors.danger, marginBottom: space.sm }]}>{error}</Text> : null}
              <Button title={`Place order · ${money(total)}`} variant="buy" style={{ borderRadius: radius.pill }} onPress={placeOrder} />
              <Text style={[styles.muted, { marginTop: space.sm }]}>
                Next you'll see the seller's EcoCash number. You pay them directly — EarnOnCampus never holds your money.
              </Text>
            </View>
          </ScrollView>
        )}
      </View>
    </Modal>
  )
}

const SANS = 'Inter_400Regular'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: colors.page },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.md, backgroundColor: colors.head },
  headerTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.onHead, flex: 1, marginRight: space.md },
  close: { fontSize: 18, color: colors.onHead },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.xs, padding: space.lg },
  body: { fontFamily: SANS, fontSize: 15, lineHeight: 22, color: colors.ink },
  muted: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  sectionTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.ink, marginBottom: 2 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, gap: space.md },
  totalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, marginTop: space.sm, paddingTop: space.sm },
  total: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink },
  done: { fontFamily: SANS_SEMI, fontSize: 22, color: colors.success, textAlign: 'center' },
  eco: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.rule, borderRadius: radius.sm, backgroundColor: '#FFFCF5', padding: space.lg, marginVertical: space.md, alignItems: 'center' },
  ecoNum: { fontFamily: SANS_SEMI, fontSize: 30, letterSpacing: 0.8, color: colors.ink },
})
