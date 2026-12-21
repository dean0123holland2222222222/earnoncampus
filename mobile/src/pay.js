import { Fragment, useEffect, useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from './api'
import { forgetRecentOrder } from './cart'
import { Appear, PressScale } from './motion'
import { openWhatsapp } from './store-ui'
import { Button, Field, SheetHeader, useKeyboardOpen } from './ui'
import { colors, radius, space } from './theme'

// ─────────────────────────────────────────────────────────────────────────────
//  Paying for an order. One page, used after checkout, from the cart's
//  reminder and from "Your orders", so paying always looks the same:
//    due      send this much to this EcoCash number, then "I've paid"
//    claimed  the buyer says they paid; the seller is checking
//    paid     the seller confirmed it
//  The money goes straight to the seller. The app can't see EcoCash, so
//  "I've paid" is only ever the buyer's word until the seller confirms.
// ─────────────────────────────────────────────────────────────────────────────

const money = (n) => `$${Number(n || 0).toFixed(2)}`

export const orderState = (o) => (o.status === 'paid' ? 'paid' : o.buyerPaid ? 'claimed' : 'due')
export const ORDER_BADGES = {
  due: { label: 'Not paid yet', style: { backgroundColor: '#FFF3D6', color: '#8A5A00' } },
  claimed: { label: 'Seller is checking', style: { backgroundColor: '#E4E9FB', color: '#2F4699' } },
  paid: { label: 'Paid ✓', style: { backgroundColor: '#E6F4EA', color: colors.success } },
}

export const payTitle = (o) => (orderState(o) === 'due' ? 'Pay for your order' : 'Your payment')

// Sellers type their number many ways: show "077 123 4567", copy "0771234567".
// Anything that isn't a phone number (a merchant code) is left as it is.
function localNumber(input) {
  const d = String(input || '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('263')) return `0${d.slice(3)}`
  if (d.length === 9 && d.startsWith('7')) return `0${d}`
  return d || String(input || '')
}
function prettyNumber(input) {
  const d = localNumber(input)
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : d
}

function dialEcocash() {
  Linking.openURL('tel:*151%23').catch(() => Alert.alert('Dial *151#', 'Open your phone’s dialler and call *151# to use EcoCash.'))
}

// ── Where you are: Order → Pay → Confirmed ──────────────────────────────────
// at: 0 ordering, 1 paying, 2 waiting for the seller, 3 all done
const STEPS = ['Order', 'Pay', 'Confirmed']
export function Steps({ at }) {
  return (
    <View style={styles.steps} accessible accessibilityLabel={at >= 3 ? 'All done' : `Step ${at + 1} of 3: ${STEPS[at]}`}>
      {STEPS.map((label, i) => {
        const done = i < at
        const now = i === at
        return (
          <Fragment key={label}>
            {i > 0 ? <View style={[styles.stepLine, (done || now) && { backgroundColor: colors.success }]} /> : null}
            <View style={[styles.stepDot, done && styles.stepDone, now && styles.stepNow]}>
              <Text style={[styles.stepNum, (done || now) && { color: colors.onInk }]}>{done ? '✓' : i + 1}</Text>
            </View>
            <Text style={[styles.stepTxt, (done || now) && { color: colors.ink }, now && { fontFamily: SANS_SEMI }]}>{label}</Text>
          </Fragment>
        )
      })}
    </View>
  )
}

function CopyButton({ value, label }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await Clipboard.setStringAsync(value)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1800)
    } catch { Alert.alert('Couldn’t copy', value) }
  }
  return (
    <PressScale onPress={copy} style={[styles.copy, copied && styles.copied]} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Copy ${label}`}>
      <Text style={[styles.copyTxt, copied && { color: colors.success }]}>{copied ? 'Copied ✓' : 'Copy'}</Text>
    </PressScale>
  )
}

// order: { id, reference, total, status, buyerPaid, shopName, ecocashNumber,
//          ecocashName, whatsappUrl, fulfilment }
export function PayBody({ order, justPlaced, onClose, onMessage, onChanged }) {
  const insets = useSafeAreaInsets()
  const keyboardOpen = useKeyboardOpen()
  const [o, setO] = useState(order)
  const [asking, setAsking] = useState(false) // "I've paid" tapped: ask for the code
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const state = orderState(o)

  const claim = async () => {
    setError(null); setBusy(true)
    try {
      const r = await api(`/me/purchases/${encodeURIComponent(o.id)}/paid`, { method: 'POST', auth: true, body: { code: code.trim() } })
      const next = { ...o, status: r.status, buyerPaid: r.buyerPaid, whatsappUrl: r.whatsappUrl || o.whatsappUrl }
      await forgetRecentOrder(o.reference) // the cart needn't remind you any more
      setO(next); setAsking(false)
      onChanged?.(next)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const whatsapp = () => openWhatsapp(o.whatsappUrl, 'Your order is saved. Install WhatsApp, or contact the seller directly.')

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Steps at={state === 'due' ? 1 : state === 'claimed' ? 2 : 3} />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: (keyboardOpen ? 0 : insets.bottom) + space.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {asking && state !== 'paid' ? (
          <Appear key="asking" style={styles.card}>
            <Text style={styles.big}>{state === 'due' ? `Sent ${money(o.total)}?` : 'Your EcoCash code'}</Text>
            <Text style={[styles.body, styles.mid, { marginBottom: space.lg }]}>
              Add the code from your EcoCash SMS so {o.shopName} can find your payment quickly.
            </Text>
            <Field label={state === 'due' ? 'EcoCash code (optional)' : 'EcoCash code'} value={code} onChangeText={setCode} placeholder="MP241221.1405.A12345" autoCapitalize="characters" autoCorrect={false} maxLength={40} />
            {error ? <Text style={[styles.muted, { color: colors.danger, marginBottom: space.sm }]}>{error}</Text> : null}
            <Button title={state === 'due' ? 'Yes, tell the seller' : 'Send the code'} variant="buy" loading={busy} disabled={state !== 'due' && !code.trim()} style={styles.pill} onPress={claim} />
            <Button title={state === 'due' ? 'Not yet' : 'Cancel'} variant="plain" disabled={busy} style={styles.pill} onPress={() => { setAsking(false); setError(null) }} />
          </Appear>
        ) : state !== 'due' ? (
          <Appear key={state} style={styles.card}>
            <View style={[styles.tick, state === 'claimed' && { backgroundColor: '#2F4699' }]}>
              <Text style={styles.tickTxt}>{state === 'paid' ? '✓' : '⏳'}</Text>
            </View>
            <Text style={styles.big}>{state === 'paid' ? 'Payment confirmed' : `${o.shopName} is checking`}</Text>
            <Text style={[styles.body, styles.mid]}>
              {state === 'paid'
                ? `${o.shopName} has your ${money(o.total)}. ${o.fulfilment === 'pickup' ? 'Agree where to collect your order.' : 'They’ll be in touch about your order.'}`
                : `You said you sent ${money(o.total)}. They’ll check their EcoCash and mark your order as paid.`}
            </Text>
            {state === 'claimed' && o.buyerPaid?.code ? <Text style={[styles.muted, styles.mid]}>EcoCash code {o.buyerPaid.code}</Text> : null}
            {state === 'claimed' && !o.buyerPaid?.code ? <Text style={[styles.link, styles.mid]} onPress={() => setAsking(true)} accessibilityRole="button">Add the EcoCash code</Text> : null}
            {state === 'claimed' && o.whatsappUrl ? (
              <>
                <Button title="Tell them on WhatsApp" variant="success" style={[styles.pill, { marginTop: space.lg }]} onPress={whatsapp} />
                <Text style={[styles.muted, styles.mid]}>They’ll see it sooner. Send the EcoCash SMS as proof.</Text>
              </>
            ) : null}
            {onMessage ? <Button title="Message in the app" variant="plain" style={styles.pill} onPress={onMessage} /> : null}
          </Appear>
        ) : (
          <Appear key="due">
            {justPlaced ? <Text style={styles.placed}>✓ Order placed with {o.shopName}</Text> : null}
            {o.ecocashNumber ? (
              <View style={styles.card}>
                <View style={styles.payRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Send</Text>
                    <Text style={styles.amount}>{money(o.total)}</Text>
                  </View>
                  <CopyButton value={Number(o.total).toFixed(2)} label="the amount" />
                </View>
                <View style={[styles.payRow, styles.payRule]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>To this EcoCash number</Text>
                    <Text style={styles.number} numberOfLines={1} adjustsFontSizeToFit>{prettyNumber(o.ecocashNumber)}</Text>
                    {o.ecocashName ? <Text style={styles.muted}>Check the name says <Text style={styles.strong}>{o.ecocashName}</Text></Text> : null}
                  </View>
                  <CopyButton value={localNumber(o.ecocashNumber)} label="the EcoCash number" />
                </View>
                <Button title="Open EcoCash (*151#)" variant="plain" style={[styles.pill, { marginTop: space.lg }]} onPress={dialEcocash} />
                {o.id ? <Button title="I’ve paid" variant="buy" style={styles.pill} onPress={() => setAsking(true)} /> : null}
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.big}>{money(o.total)} to pay</Text>
                <Text style={[styles.body, styles.mid]}>{o.shopName} hasn’t added an EcoCash number yet. Ask them how to pay.</Text>
                {o.whatsappUrl ? <Button title="Ask on WhatsApp" variant="success" style={[styles.pill, { marginTop: space.lg }]} onPress={whatsapp} /> : null}
                {onMessage ? <Button title="Message in the app" variant="plain" style={styles.pill} onPress={onMessage} /> : null}
                {o.id ? <Button title="I’ve paid" variant="buy" style={styles.pill} onPress={() => setAsking(true)} /> : null}
              </View>
            )}
            {o.ecocashNumber && (o.whatsappUrl || onMessage) ? (
              <View style={styles.ask}>
                <Text style={styles.muted}>Something to ask first?</Text>
                <View style={styles.askLinks}>
                  {onMessage ? <Text style={styles.link} onPress={onMessage}>Message {o.shopName}</Text> : null}
                  {o.whatsappUrl ? <Text style={styles.link} onPress={whatsapp}>WhatsApp</Text> : null}
                </View>
              </View>
            ) : null}
          </Appear>
        )}
        <Text style={[styles.muted, styles.mid, { marginTop: space.lg }]}>
          {asking ? '' : state === 'due' ? 'You can pay later from You → Your orders.\n' : 'You can check on it in You → Your orders.\n'}Ref {o.reference}
        </Text>
        {state !== 'due' && !asking ? <Button title="Done" variant="plain" style={styles.pill} onPress={onClose} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

// The same page as its own sheet, for "Pay now" in the cart and Your orders.
export function PayModal({ order, onClose, onMessage, onChanged }) {
  const [live, setLive] = useState(null) // the order as it changes while the sheet is open
  useEffect(() => { setLive(null) }, [order])
  if (!order) return null
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={{ flex: 1, backgroundColor: colors.page }}>
        <SheetHeader title={payTitle(live || order)} subtitle={order.shopName} onClose={onClose} />
        <PayBody
          order={order}
          onClose={onClose}
          onMessage={onMessage ? () => { onClose(); onMessage(order) } : undefined}
          onChanged={(next) => { setLive(next); onChanged?.(next) }}
        />
      </View>
    </Modal>
  )
}

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  stepLine: { flex: 1, height: 2, borderRadius: 1, backgroundColor: colors.rule, marginHorizontal: space.sm },
  stepDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center' },
  stepDone: { backgroundColor: colors.success },
  stepNow: { backgroundColor: colors.ink },
  stepNum: { fontFamily: SANS_SEMI, fontSize: 12, lineHeight: 16, color: colors.muted },
  stepTxt: { fontFamily: SANS, fontSize: 13, color: colors.muted, marginLeft: 6 },

  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: space.lg },
  placed: { fontFamily: SANS_SEMI, fontSize: 15, color: colors.success, textAlign: 'center', marginBottom: space.md },
  payRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  payRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, marginTop: space.md, paddingTop: space.md },
  label: { fontFamily: SANS, fontSize: 13, color: colors.muted },
  amount: { fontFamily: 'Fraunces_600SemiBold', fontSize: 38, lineHeight: 46, letterSpacing: -0.5, color: colors.ink },
  number: { fontFamily: SANS_SEMI, fontSize: 25, lineHeight: 33, letterSpacing: 0.3, color: colors.ink },
  copy: { minWidth: 78, height: 38, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.rule, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  copied: { borderColor: colors.success, backgroundColor: '#E6F4EA' },
  copyTxt: { fontFamily: SANS_SEMI, fontSize: 13, color: colors.ink },
  pill: { borderRadius: radius.pill, height: 48, marginTop: space.sm },

  ask: { alignItems: 'center', marginTop: space.lg, gap: 4 },
  askLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.xl },
  link: { fontFamily: SANS_MED, fontSize: 14, lineHeight: 28, color: colors.link },

  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: space.md },
  tickTxt: { fontSize: 26, lineHeight: 34, color: colors.onInk },
  big: { fontFamily: SANS_SEMI, fontSize: 20, lineHeight: 27, color: colors.ink, textAlign: 'center' },
  body: { fontFamily: SANS, fontSize: 15, lineHeight: 22, color: colors.inkSoft },
  muted: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  strong: { fontFamily: SANS_SEMI, color: colors.ink },
  mid: { textAlign: 'center', marginTop: 6 },
})
