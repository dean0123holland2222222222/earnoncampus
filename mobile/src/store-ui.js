import { memo, useEffect, useRef, useState } from 'react'
import { Alert, Animated, Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from './api'
import { useAuth } from './auth'
import { useCart } from './cart'
import { CATEGORY_KEYS, tintOf } from './categories'
import { devLog } from './devlog'
import { photoUrl } from './config'
import { formatDistance } from './geo'
import { Appear, Bump, PressScale, Pulse, useBump, useFly, useFlyTarget } from './motion'
import { Button, Field, Price } from './ui'
import { colors, radius, space } from './theme'

// Shared pieces of the buyer-side store: the dark header with search and cart,
// the category strip, product cards, and the report sheet.

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'
const SERIF = 'Fraunces_600SemiBold'

// Plenty of cheap Android handsets have no WhatsApp installed: say so instead
// of leaving a button that does nothing.
export function openWhatsapp(url, fallback = 'Install WhatsApp to message this seller.') {
  Linking.openURL(url).catch(() => Alert.alert('WhatsApp not available', fallback))
}
export const waLink = (digits, text) => `https://wa.me/${String(digits || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
export const askText = (item, shopName) => `Hi! I'm interested in "${item.name}" from your ${shopName} shop on EarnOnCampus. Is it available?`

export function toast(message) {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT)
}

// ── Header: logo, cart with count, big search bar ───────────────────────────
// On the home screen the search filters live; anywhere else, submitting it
// jumps to the home screen with the results.
export function StoreHeader({ onBack, query = '', onChangeQuery }) {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation()
  const { count } = useCart()
  const { seller } = useAuth()
  const first = (seller?.name || '').trim().split(/\s+/)[0]
  const [text, setText] = useState(query)
  useEffect(() => { setText(query) }, [query])
  // Items added on this screen fly here, and the cart bumps when they land.
  const cartRef = useRef(null)
  const [cartScale, landed] = useBump(1.35)
  useFlyTarget(cartRef, landed)

  const submit = () => {
    if (onChangeQuery) return onChangeQuery(text)
    navigation.navigate('Shops', { screen: 'Marketplace', params: { q: text.trim() } })
  }

  return (
    <View style={[s.head, { paddingTop: insets.top + space.sm }]}>
      <View style={s.topRow}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityLabel="Back">
            <Text style={s.backTxt}>‹</Text>
          </Pressable>
        ) : null}
        <Text style={s.logo} numberOfLines={1} adjustsFontSizeToFit>EarnOn<Text style={{ color: colors.amber }}>Campus</Text></Text>
        <Pressable onPress={() => navigation.navigate('You')} hitSlop={10} style={s.youBtn} accessibilityLabel={seller ? 'Your account' : 'Sign in'}>
          <Text style={s.youTxt} numberOfLines={1}>{seller ? `Hi, ${first || 'you'}` : 'Sign in'} ›</Text>
        </Pressable>
        <Pressable onPress={() => navigation.navigate('Cart')} hitSlop={10} style={s.cartBtn} accessibilityLabel={`Cart, ${count} items`}>
          <View ref={cartRef} collapsable={false}>
            <Animated.Text style={[s.cartIcon, { transform: [{ scale: cartScale }] }]}>🛒</Animated.Text>
          </View>
          <Text style={s.cartCount}>{count}</Text>
        </Pressable>
      </View>
      <View style={s.searchRow}>
        <TextInput
          value={text}
          onChangeText={(v) => { setText(v); onChangeQuery?.(v) }}
          onSubmitEditing={submit}
          returnKeyType="search"
          placeholder="Search food, thrift, printing…"
          placeholderTextColor="#8A847F"
          selectionColor={colors.buy}
          style={s.input}
        />
        <Pressable onPress={submit} style={s.searchBtn} accessibilityLabel="Search">
          <Text style={{ fontSize: 17 }}>🔍</Text>
        </Pressable>
      </View>
    </View>
  )
}

// ── Plain page header (Inbox, a chat): the same dark band, with a title ──────
export function PageHeader({ title, subtitle, onBack, onTitlePress, right }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[s.head, { paddingTop: insets.top + space.sm }]}>
      <View style={s.topRow}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityLabel="Back">
            <Text style={s.backTxt}>‹</Text>
          </Pressable>
        ) : null}
        <Pressable style={{ flex: 1, minHeight: 34, justifyContent: 'center' }} onPress={onTitlePress} disabled={!onTitlePress}>
          <Text style={s.pageTitle} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={s.pageSub} numberOfLines={1}>{subtitle}</Text> : null}
        </Pressable>
        {right || null}
      </View>
    </View>
  )
}

export function CategoryStrip({ active, onPick }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.cats} contentContainerStyle={s.catsInner} keyboardShouldPersistTaps="handled">
      {[null, ...CATEGORY_KEYS].map((c) => {
        const on = (active || null) === c
        return (
          <Pressable key={c || 'all'} onPress={() => onPick(c)} style={[s.cat, on && s.catOn]} hitSlop={4}>
            <Text style={[s.catTxt, on && s.catTxtOn]}>{c || 'All'}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

export function InfoStrip({ children }) {
  return <View style={s.strip}><Text style={s.stripTxt}>{children}</Text></View>
}

// ── Add to cart → − n + stepper ─────────────────────────────────────────────
// `from` is a ref to the item's photo: a copy of it flies to the cart.
export function CartControl({ item, shop, from }) {
  const { qtyOf, setQty, add } = useCart()
  const { fly } = useFly()
  const n = qtyOf(shop.slug, item.id)
  // The button and the stepper swap places with a small pop.
  const [scale, pop] = useBump(0.9)
  const inCart = n > 0
  const was = useRef(inCart)
  useEffect(() => { if (was.current !== inCart) { was.current = inCart; pop() } }, [inCart, pop])
  const addOne = () => {
    add(shop, item, 1)
    if (!fly(from, item)) toast('Added to cart')
  }
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      {inCart ? <Stepper n={n} onSet={(q) => setQty(shop, item, q)} /> : (
        <PressScale onPress={addOne} style={s.addBtn} accessibilityRole="button" accessibilityLabel={`Add ${item.name} to cart`}>
          <Text style={s.addTxt}>Add to cart</Text>
        </PressScale>
      )}
    </Animated.View>
  )
}

function Stepper({ n, onSet }) {
  return (
    <View style={s.qty}>
      <Pressable onPress={() => onSet(n - 1)} style={s.qtyBtn} hitSlop={4} accessibilityLabel={n === 1 ? 'Remove from cart' : 'Remove one'}>
        <Text style={s.qtyTxt}>{n === 1 ? '🗑' : '−'}</Text>
      </Pressable>
      <Bump value={n}><Text style={s.qtyNum}>{n}</Text></Bump>
      <Pressable onPress={() => onSet(n + 1)} style={s.qtyBtn} hitSlop={4} accessibilityLabel="Add one">
        <Text style={s.qtyTxt}>+</Text>
      </Pressable>
    </View>
  )
}

// ── Photo ───────────────────────────────────────────────────────────────────
// A photo that fills its parent box (give the parent a size, or aspectRatio +
// width). Absolutely positioned so it never depends on percentage sizes, and
// if the photo can't load it shows `fallback` (an emoji or initial) instead of
// an empty square. In development the reason is printed in the Metro log.
export function Photo({ uri, fallback = null }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [uri])
  if (!uri || failed) return fallback
  return (
    <Image
      source={{ uri: photoUrl(uri) }}
      style={StyleSheet.absoluteFill}
      resizeMode="cover"
      onError={(e) => {
        devLog('photo-FAILED', `${uri} ${e?.nativeEvent?.error || 'unknown error'}`)
        setFailed(true)
      }}
    />
  )
}

// ── Product card ────────────────────────────────────────────────────────────
// The whole card opens the item and gives a little when pressed. On top of the
// photo: "New" for three days, or how many were ordered (real orders only), and
// where to find it. With `intro`, the first cards rise into place in turn.
const NEW_FOR = 3 * 24 * 60 * 60 * 1000
const POPULAR = 5

export const ProductCard = memo(function ProductCard({ item, shop, width, distance, hideShop, intro = false, index = 0, onOpen, onOpenShop }) {
  const photo = useRef(null)
  const isService = item.type === 'service'
  const popular = item.ordered >= POPULAR
  const fresh = !popular && item.createdAt > 0 && Date.now() - item.createdAt < NEW_FOR
  const open = () => onOpen(item)
  return (
    <Appear play={intro} delay={Math.min(index, 7) * 45} from={16} style={{ width }}>
      {/* Not one big button to a screen reader: the title opens the item, and
          the shop link and cart button stay reachable on their own. */}
      <PressScale to={0.97} dim={1} onPress={open} unstable_pressDelay={70} accessible={false} style={s.card}>
        <View ref={photo} collapsable={false} style={[s.imgWrap, { backgroundColor: tintOf(item.category, shop.category) }]}>
          <Photo uri={item.image} fallback={<Text style={s.emoji}>{item.emoji || '🛍️'}</Text>} />
          {popular ? <Text style={[s.tag, s.tagHot]}>🔥 {item.ordered} ordered</Text> : fresh ? <Text style={[s.tag, s.tagNew]}>New</Text> : null}
          {item.campuses?.length ? <Text numberOfLines={1} style={s.place}>📍 {item.campuses.join(', ')}</Text> : null}
        </View>
        <View style={s.body}>
          <Text numberOfLines={2} style={s.title} onPress={open} accessibilityRole="button">{item.name}</Text>
          {isService ? <Text style={s.svc}>SERVICE</Text> : null}
          <Price value={item.price} from={isService} size={22} />
          {item.ordered >= 2 && !popular ? <Text style={s.meta}>{item.ordered} ordered</Text> : null}
          {!hideShop ? (
            <Pressable onPress={() => onOpenShop?.(shop.slug)} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Shop: ${shop.name}`}>
              <Text numberOfLines={1} style={s.meta}>
                <Text style={s.link}>{shop.name}</Text>
                {shop.verified ? <Text style={s.tick}> ✓</Text> : null}
                {distance != null ? `  ·  ${formatDistance(distance)}` : ''}
              </Text>
            </Pressable>
          ) : null}
          <View style={s.act}>
          {isService ? (
            // Services are priced "from $X": never checked out at that figure.
            // The buyer asks, and the two of them agree the price.
            shop.whatsapp ? (
              <PressScale onPress={() => openWhatsapp(waLink(shop.whatsapp, askText(item, shop.name)))} style={[s.addBtn, s.plainBtn]} accessibilityRole="button">
                <Text style={s.addTxt}>Ask on WhatsApp</Text>
              </PressScale>
            ) : <Text style={s.meta}>Ask the shop to book</Text>
          ) : <CartControl item={item} shop={shop} from={photo} />}
          </View>
        </View>
      </PressScale>
    </Appear>
  )
})

// Card-shaped placeholders while the first items load.
export function CardSkeletons({ width, gap = 8, count = 6 }) {
  return (
    <Pulse style={{ flexDirection: 'row', flexWrap: 'wrap', gap, padding: gap }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[s.card, { width, flexGrow: 0 }]}>
          <View style={[s.imgWrap, { backgroundColor: colors.wash }]} />
          <View style={[s.body, { gap: 9 }]}>
            <View style={[s.bone, { width: '85%' }]} />
            <View style={[s.bone, { width: '40%', height: 16 }]} />
            <View style={[s.bone, { height: 36, borderRadius: radius.pill, marginTop: 4 }]} />
          </View>
        </View>
      ))}
    </Pulse>
  )
}

// ── Report a shop or item ───────────────────────────────────────────────────
// Google Play expects any app hosting listings people write to let users flag
// them; it's also the backstop for whatever the automatic check lets through.
const REPORT_REASONS = [
  { key: 'scam', label: 'Scam or fraud' },
  { key: 'not-as-described', label: 'Not as described' },
  { key: 'offensive', label: 'Offensive content' },
  { key: 'illegal', label: 'Banned or illegal item' },
  { key: 'other', label: 'Something else' },
]

// Reports a shop or item by default. A chat passes its own title, reasons and
// onSubmit (it reports the conversation, not a shop).
export function ReportModal({ visible, slug, productId = '', shopName, onClose, title, note, reasons = REPORT_REASONS, onSubmit }) {
  const insets = useSafeAreaInsets()
  const [reason, setReason] = useState(reasons[0].key)
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [sent, setSent] = useState(false)

  const submit = async () => {
    setErr(null); setBusy(true)
    try {
      if (onSubmit) await onSubmit({ reason, detail })
      else await api('/report', { method: 'POST', body: { slug, productId, reason, detail } })
      setSent(true)
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const close = () => { setSent(false); setDetail(''); setReason(reasons[0].key); setErr(null); onClose() }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xxl }}>
        {sent ? (
          <>
            <Text style={s.modalTitle}>Thank you.</Text>
            <Text style={s.body15}>We've received your report about {shopName} and will look into it.</Text>
            <Button title="Done" style={{ marginTop: space.xl }} onPress={close} />
          </>
        ) : (
          <>
            <Text style={s.modalTitle}>{title || (productId ? 'Report this item' : `Report ${shopName}`)}</Text>
            <Text style={[s.meta, { marginTop: space.sm }]}>{note || "Tell us what's wrong. Reports are private and reviewed by EarnOnCampus."}</Text>
            <View style={{ marginTop: space.lg }}>
              {reasons.map((r) => (
                <Pressable key={r.key} onPress={() => setReason(r.key)} style={[s.reasonRow, reason === r.key && s.reasonRowOn]}>
                  <Text style={[s.reasonTxt, reason === r.key && { color: colors.onInk }]}>{r.label}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Anything else? (optional)" value={detail} onChangeText={setDetail} multiline placeholder="What happened?" />
            {err ? <Text style={[s.meta, { color: colors.danger }]}>{err}</Text> : null}
            <Button title="Send report" loading={busy} style={{ marginTop: space.md }} onPress={submit} />
            <Button title="Cancel" variant="quiet" style={{ marginTop: space.sm }} onPress={close} />
          </>
        )}
      </ScrollView>
    </Modal>
  )
}

export const storeStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  band: { backgroundColor: colors.surface, paddingVertical: space.md, paddingHorizontal: space.md, marginVertical: space.sm },
  secTitle: { fontFamily: SANS_SEMI, fontSize: 18, color: colors.ink, paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm },
  secCount: { fontFamily: SANS, fontSize: 13, color: colors.muted },
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  muted: { fontFamily: SANS, fontSize: 14, color: colors.inkSoft, lineHeight: 21, textAlign: 'center' },
  link: { fontFamily: SANS_MED, fontSize: 14, color: colors.link },
})

const s = StyleSheet.create({
  head: { backgroundColor: colors.head, paddingHorizontal: space.md, paddingBottom: space.md },
  topRow: { flexDirection: 'row', alignItems: 'center' },
  back: { paddingRight: space.md, marginLeft: -2 },
  backTxt: { color: colors.onHead, fontSize: 32, lineHeight: 34, fontFamily: SANS },
  logo: { flex: 1, fontFamily: SERIF, fontSize: 21, color: colors.onHead, letterSpacing: -0.2 },
  pageTitle: { fontFamily: SANS_SEMI, fontSize: 18, color: colors.onHead },
  pageSub: { fontFamily: SANS, fontSize: 12, color: '#CFC7C0', marginTop: 1 },
  youBtn: { maxWidth: 130, paddingLeft: space.sm },
  youTxt: { fontFamily: SANS_MED, fontSize: 14, color: colors.onHead },
  cartBtn: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md },
  cartIcon: { fontSize: 24 },
  cartCount: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.amber, marginLeft: 2, minWidth: 14 },
  searchRow: { flexDirection: 'row', marginTop: space.sm, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  input: { flex: 1, height: 44, paddingHorizontal: space.md, fontFamily: SANS, fontSize: 16, color: colors.ink },
  searchBtn: { width: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.amber },
  cats: { backgroundColor: colors.head2, flexGrow: 0 },
  catsInner: { paddingHorizontal: space.sm, paddingVertical: 6 },
  cat: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 4, borderWidth: 1, borderColor: 'transparent', marginRight: 2 },
  catOn: { borderColor: colors.amber },
  catTxt: { fontFamily: SANS_MED, fontSize: 14, color: colors.onHead },
  catTxtOn: { color: colors.amber, fontFamily: SANS_SEMI },
  strip: { backgroundColor: colors.strip, paddingHorizontal: space.md, paddingVertical: 7 },
  stripTxt: { fontFamily: SANS, fontSize: 12, color: '#EDE7E1' },

  card: { flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  imgWrap: { width: '100%', aspectRatio: 1, backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  emoji: { fontSize: 60 },
  tag: { position: 'absolute', top: 8, left: 8, fontFamily: SANS_SEMI, fontSize: 11, lineHeight: 15, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  tagHot: { backgroundColor: colors.ink, color: colors.onInk },
  tagNew: { backgroundColor: colors.amber, color: colors.ink },
  place: { position: 'absolute', left: 8, bottom: 8, maxWidth: '85%', fontFamily: SANS_SEMI, fontSize: 11, lineHeight: 15, color: colors.ink, backgroundColor: 'rgba(255,255,255,0.93)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  bone: { height: 11, borderRadius: 6, backgroundColor: colors.wash },
  body: { padding: 10, flexGrow: 1, gap: 3 },
  title: { fontFamily: SANS_MED, fontSize: 14, lineHeight: 19, color: colors.ink },
  svc: { alignSelf: 'flex-start', fontFamily: SANS_SEMI, fontSize: 10, letterSpacing: 0.6, color: colors.inkSoft, backgroundColor: colors.wash, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 3, overflow: 'hidden' },
  meta: { fontFamily: SANS, fontSize: 12, lineHeight: 17, color: colors.muted },
  link: { color: colors.link, fontFamily: SANS_MED },
  tick: { color: colors.success, fontFamily: SANS_SEMI },
  act: { marginTop: 'auto', paddingTop: 8 },
  addBtn: { height: 36, borderRadius: radius.pill, backgroundColor: colors.amber, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  plainBtn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.rule },
  addTxt: { fontFamily: SANS_SEMI, fontSize: 13, color: colors.ink },
  qty: { height: 36, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  qtyBtn: { width: 40, height: '100%', alignItems: 'center', justifyContent: 'center' },
  qtyTxt: { fontSize: 17, color: colors.ink },
  qtyNum: { fontFamily: SANS_SEMI, fontSize: 15, color: colors.ink },

  modalTitle: { fontFamily: SERIF, fontSize: 26, color: colors.ink },
  body15: { fontFamily: SANS, fontSize: 15, lineHeight: 22, color: colors.ink, marginTop: space.sm },
  reasonRow: { paddingVertical: space.md, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, marginBottom: space.sm },
  reasonRowOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  reasonTxt: { fontFamily: SANS, fontSize: 15, color: colors.ink },
})
