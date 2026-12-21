import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, FlatList, Keyboard, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { useAuth } from '../auth'
import { useInbox } from '../inbox'
import { PageHeader, Photo, ReportModal } from '../store-ui'
import { colors, radius, space } from '../theme'
import AuthScreen from './AuthScreen'

// One conversation between a buyer and a shop. Opened with one of:
//   { id }                         from the Inbox
//   { slug, product? }             "Message seller" on an item or a shop
//   { orderId, orderRef }          "Message seller/buyer" on an order
// plus an optional `title` to show while it loads. Nothing is created until the
// first message is sent. While the screen is open it asks for new messages
// every few seconds (there are no push notifications yet).
const POLL_MS = 4000
const MAX_LEN = 1000

const CHAT_REASONS = [
  { key: 'scam', label: 'Scam or fraud' },
  { key: 'harassment', label: 'Harassment or threats' },
  { key: 'offensive', label: 'Offensive messages' },
  { key: 'spam', label: 'Spam' },
  { key: 'other', label: 'Something else' },
]

export default function ChatScreen({ route, navigation }) {
  const { seller } = useAuth()
  const params = route.params || {}
  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.popTo('Tabs'))
  if (!seller) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <PageHeader title={params.title || 'Messages'} onBack={back} />
        <AuthScreen intent="messages" embedded />
      </View>
    )
  }
  return <Thread params={params} navigation={navigation} onBack={back} />
}

const byTime = (a, b) => a.at - b.at
const dayOf = (t) => new Date(t).toDateString()
const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
function dayLabel(t) {
  const days = Math.round((new Date(new Date().toDateString()) - new Date(dayOf(t))) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

function Thread({ params, navigation, onBack }) {
  const insets = useSafeAreaInsets()
  const { refresh: refreshBadge } = useInbox()
  const [id, setId] = useState(params.id || null)
  const [conv, setConv] = useState(null) // header from the server: title, role, canSend, seenAt…
  const [found, setFound] = useState(null) // { title, role } before a conversation exists
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState(null) // can't open this chat at all
  const [text, setText] = useState(params.draft || '')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(null)
  // What the next message is about: the item or order this chat was opened from.
  const [aboutProduct, setAboutProduct] = useState(params.product || null)
  const [aboutOrder, setAboutOrder] = useState(params.orderId ? (params.orderRef || 'your order') : null)
  const [menu, setMenu] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  const idRef = useRef(id)
  const lastAt = useRef(0)
  const polling = useRef(false)
  // The first message of this visit goes through the item/order it came from,
  // so the seller sees what it's about; later ones go straight to the chat.
  const contextUsed = useRef(!(params.slug || params.orderId))

  const merge = useCallback((incoming) => {
    if (!incoming.length) return
    for (const m of incoming) if (m.at > lastAt.current) lastAt.current = m.at
    setMessages((prev) => {
      const have = new Set(prev.map((m) => m.id))
      const add = incoming.filter((m) => !have.has(m.id))
      return add.length ? [...prev, ...add].sort(byTime) : prev
    })
  }, [])

  // Fetch whatever is newer than what we have (everything, the first time).
  // strict: report failures (the first load); polls just try again later.
  const fetchNew = useCallback(async (strict = false) => {
    if (!idRef.current || polling.current) return
    polling.current = true
    try {
      const r = await api(`/me/conversations/${idRef.current}?after=${lastAt.current}`, { auth: true })
      setConv(r.conversation)
      if (r.messages.length) { merge(r.messages); refreshBadge() }
    } catch (e) {
      if (e.status === 404) setFatal('This conversation is no longer available.')
      else if (strict) throw e
    } finally {
      polling.current = false
    }
  }, [merge, refreshBadge])

  // Open: either the conversation we were given, or find the one this
  // item/shop/order leads to (there may be none yet).
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if (!idRef.current) {
          const q = params.orderId ? `orderId=${encodeURIComponent(params.orderId)}` : `slug=${encodeURIComponent(params.slug || '')}`
          const f = await api(`/me/conversations/find?${q}`, { auth: true })
          if (cancelled) return
          setFound(f)
          if (f.id) { idRef.current = f.id; setId(f.id) }
        }
        await fetchNew(true)
      } catch (e) {
        if (!cancelled) setFatal(e.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Poll while the app is in front.
  useEffect(() => {
    if (!id) return undefined
    const poll = () => fetchNew()
    let timer = setInterval(poll, POLL_MS)
    const sub = AppState.addEventListener('change', (state) => {
      clearInterval(timer)
      if (state === 'active') { poll(); timer = setInterval(poll, POLL_MS) }
    })
    return () => { clearInterval(timer); sub.remove() }
  }, [id, fetchNew])

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false))
    return () => { show.remove(); hide.remove() }
  }, [])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true); setSendError(null)
    const temp = {
      id: `local-${Date.now()}`, mine: true, text: body, at: Date.now(), pending: true,
      product: aboutProduct && !contextUsed.current ? aboutProduct : null,
      order: aboutOrder && !contextUsed.current ? { reference: aboutOrder } : null,
    }
    setMessages((prev) => [...prev, temp])
    setText('')
    try {
      const viaContext = !contextUsed.current || !idRef.current
      const r = viaContext
        ? await api('/me/conversations', {
          method: 'POST', auth: true,
          body: { slug: params.slug, orderId: params.orderId, productId: aboutProduct?.id, attachOrder: Boolean(aboutOrder), text: body },
        })
        : await api(`/me/conversations/${idRef.current}/messages`, { method: 'POST', auth: true, body: { text: body } })
      contextUsed.current = true
      setAboutProduct(null); setAboutOrder(null)
      setConv(r.conversation)
      if (!idRef.current) { idRef.current = r.conversation.id; setId(r.conversation.id) }
      if (r.message.at > lastAt.current) lastAt.current = r.message.at
      setMessages((prev) => {
        const rest = prev.filter((m) => m.id !== temp.id)
        return rest.some((m) => m.id === r.message.id) ? rest : [...rest, r.message].sort(byTime)
      })
    } catch (e) {
      // Put the text back so nothing typed is lost.
      setMessages((prev) => prev.filter((m) => m.id !== temp.id))
      setText(body)
      setSendError(e.message)
    } finally {
      setSending(false)
    }
  }

  const role = conv?.role || found?.role || 'buyer'
  const title = conv?.title || found?.title || params.title || 'Messages'
  const slug = conv ? conv.slug : null
  const canSend = conv ? conv.canSend : true

  const goTo = (screen, screenParams) =>
    navigation.popTo('Tabs', { screen: 'Shops', params: { screen, params: screenParams, initial: false } })
  const openProduct = (p) => goTo('Product', { id: p.id })
  const openShop = slug ? () => goTo('Store', { slug }) : undefined

  const setBlocked = async (block) => {
    try {
      const r = await api(`/me/conversations/${idRef.current}/block`, { method: 'POST', auth: true, body: { block } })
      setConv(r.conversation)
    } catch (e) { Alert.alert('Could not update this chat', e.message) }
  }
  const confirmBlock = () => {
    setMenu(false)
    Alert.alert(
      `Block ${title}?`,
      'Neither of you will be able to send messages in this chat until you unblock it.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => setBlocked(true) }],
    )
  }

  // Newest first for the inverted list; a day label goes above the first
  // message of each day.
  const rows = []
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    const prev = messages[i - 1]
    rows.push({ m, day: !prev || dayOf(prev.at) !== dayOf(m.at) ? dayLabel(m.at) : null })
  }
  const lastMine = [...messages].reverse().find((m) => m.mine && !m.pending)
  const seenId = lastMine && conv?.seenAt >= lastMine.at ? lastMine.id : null

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.page }}>
      <PageHeader
        title={title}
        subtitle={role === 'seller' ? 'Customer · messages about your shop' : slug ? 'Seller · tap to visit the shop' : 'Seller'}
        onBack={onBack}
        onTitlePress={openShop}
        right={id ? (
          <Pressable onPress={() => setMenu(true)} hitSlop={12} style={s.more} accessibilityLabel="Chat options">
            <Text style={s.moreTxt}>⋯</Text>
          </Pressable>
        ) : null}
      />

      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.ink} /></View>
      ) : fatal ? (
        <View style={s.center}>
          <Text style={s.fatal}>{fatal}</Text>
          <Text style={s.link} onPress={onBack}>Go back</Text>
        </View>
      ) : (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.m.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: space.md, paddingVertical: space.md, flexGrow: 1 }}
          renderItem={({ item }) => (
            <View>
              {item.day ? <Text style={s.day}>{item.day}</Text> : null}
              <Bubble m={item.m} seen={item.m.id === seenId} onOpenProduct={openProduct} />
            </View>
          )}
          // Inverted: the "footer" sits at the top, above the oldest message.
          ListFooterComponent={
            <View style={s.intro}>
              {!messages.length ? (
                <Text style={s.introTitle}>
                  {role === 'seller' ? `Send ${title} a message` : `Ask ${title} anything`}
                </Text>
              ) : null}
              <Text style={s.introTxt}>
                Only you and {role === 'seller' ? 'this buyer' : 'the seller'} can read this chat. Your phone number isn’t shared.
                Agree the price before you pay. EarnOnCampus will never ask for your EcoCash PIN.
              </Text>
            </View>
          }
        />
      )}

      {!loading && !fatal ? (
        canSend ? (
          <View style={[s.composerWrap, { paddingBottom: keyboardOpen ? space.sm : Math.max(insets.bottom, space.sm) }]}>
            {aboutProduct || aboutOrder ? (
              <View style={s.about}>
                {aboutProduct ? (
                  <View style={s.aboutThumb}>
                    <Photo uri={aboutProduct.image} fallback={<Text style={{ fontSize: 18 }}>🛍️</Text>} />
                  </View>
                ) : null}
                <Text style={s.aboutTxt} numberOfLines={1}>
                  About: <Text style={{ fontFamily: SANS_SEMI }}>{aboutProduct ? aboutProduct.name : `order ${aboutOrder}`}</Text>
                </Text>
                <Pressable onPress={() => { setAboutProduct(null); setAboutOrder(null) }} hitSlop={10} accessibilityLabel="Don't attach">
                  <Text style={s.aboutX}>✕</Text>
                </Pressable>
              </View>
            ) : null}
            {sendError ? <Text style={s.sendError}>{sendError}</Text> : null}
            <View style={s.composer}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Write a message…"
                placeholderTextColor={colors.muted}
                selectionColor={colors.accent}
                multiline
                maxLength={MAX_LEN}
                style={s.input}
              />
              <Pressable
                onPress={send}
                disabled={!text.trim() || sending}
                style={({ pressed }) => [s.send, (!text.trim() || sending) && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
                accessibilityLabel="Send"
              >
                <Text style={s.sendTxt}>Send</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={[s.closed, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
            <Text style={s.closedTxt}>{conv?.reason || 'You can’t send messages in this chat.'}</Text>
            {conv?.blockedByMe ? <Text style={s.link} onPress={() => setBlocked(false)}>Unblock</Text> : null}
          </View>
        )
      ) : null}

      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={s.scrim} onPress={() => setMenu(false)}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + space.md }]}>
            {openShop ? <SheetRow label="Visit the shop" onPress={() => { setMenu(false); openShop() }} /> : null}
            {conv?.blockedByMe
              ? <SheetRow label="Unblock" onPress={() => { setMenu(false); setBlocked(false) }} />
              : <SheetRow label={`Block ${role === 'seller' ? 'this buyer' : 'this shop'}`} danger onPress={confirmBlock} />}
            <SheetRow label="Report this chat" danger onPress={() => { setMenu(false); setReporting(true) }} />
            <SheetRow label="Cancel" onPress={() => setMenu(false)} last />
          </View>
        </Pressable>
      </Modal>

      <ReportModal
        visible={reporting}
        shopName={title}
        title="Report this chat"
        note="Tell us what's wrong. EarnOnCampus will see the last messages in this chat to look into it."
        reasons={CHAT_REASONS}
        onSubmit={({ reason, detail }) => api(`/me/conversations/${idRef.current}/report`, { method: 'POST', auth: true, body: { reason, detail } })}
        onClose={() => setReporting(false)}
      />
    </KeyboardAvoidingView>
  )
}

function Bubble({ m, seen, onOpenProduct }) {
  return (
    <View style={[s.bWrap, m.mine ? s.right : s.left]}>
      <View style={[s.bubble, m.mine ? s.mine : s.theirs, m.pending && { opacity: 0.6 }]}>
        {m.product ? (
          <Pressable onPress={() => onOpenProduct(m.product)} style={[s.card, m.mine && s.cardMine]} accessibilityRole="button" accessibilityLabel={`Open ${m.product.name}`}>
            <View style={s.cardThumb}>
              <Photo uri={m.product.image} fallback={<Text style={{ fontSize: 20 }}>🛍️</Text>} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.cardName, m.mine && s.onInk]} numberOfLines={2}>{m.product.name}</Text>
              {m.product.price != null ? <Text style={[s.cardPrice, m.mine && s.onInkSoft]}>${Number(m.product.price).toFixed(2)}</Text> : null}
            </View>
          </Pressable>
        ) : null}
        {m.order ? <Text style={[s.orderRef, m.mine && s.onInkSoft]}>Order {m.order.reference}</Text> : null}
        <Text style={[s.msg, m.mine && s.onInk]} selectable>{m.text}</Text>
        <Text style={[s.time, m.mine && s.onInkSoft]}>{m.pending ? 'Sending…' : clock(m.at)}</Text>
      </View>
      {seen ? <Text style={s.seen}>Seen</Text> : null}
    </View>
  )
}

function SheetRow({ label, onPress, danger, last }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.sheetRow, !last && s.sheetRule, pressed && { backgroundColor: colors.wash }]}>
      <Text style={[s.sheetTxt, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  )
}

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md },
  fatal: { fontFamily: SANS, fontSize: 15, color: colors.inkSoft, textAlign: 'center' },
  link: { fontFamily: SANS_SEMI, fontSize: 14, color: colors.link },
  more: { paddingLeft: space.md },
  moreTxt: { fontSize: 26, lineHeight: 28, color: colors.onHead },

  intro: { alignItems: 'center', paddingVertical: space.lg, paddingHorizontal: space.md, gap: space.xs },
  introTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.ink, textAlign: 'center' },
  introTxt: { fontFamily: SANS, fontSize: 12, lineHeight: 18, color: colors.muted, textAlign: 'center' },
  day: { alignSelf: 'center', fontFamily: SANS_MED, fontSize: 12, color: colors.muted, marginVertical: space.sm },

  bWrap: { marginVertical: 3, maxWidth: '82%' },
  left: { alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  bubble: { borderRadius: 16, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  theirs: { backgroundColor: colors.surface, borderTopLeftRadius: 4 },
  mine: { backgroundColor: colors.ink, borderTopRightRadius: 4 },
  msg: { fontFamily: SANS, fontSize: 15, lineHeight: 21, color: colors.ink },
  onInk: { color: colors.onInk },
  onInkSoft: { color: '#CFC7C0' },
  time: { fontFamily: SANS, fontSize: 11, color: colors.muted, marginTop: 2, alignSelf: 'flex-end' },
  seen: { fontFamily: SANS, fontSize: 11, color: colors.muted, marginTop: 2 },
  orderRef: { fontFamily: SANS_MED, fontSize: 12, color: colors.muted, marginBottom: 2 },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: 6, marginBottom: 6, borderRadius: radius.xs, backgroundColor: colors.wash, minWidth: 200 },
  cardMine: { backgroundColor: '#2D2622' },
  cardThumb: { width: 44, height: 44, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  cardName: { fontFamily: SANS_MED, fontSize: 13, lineHeight: 18, color: colors.ink },
  cardPrice: { fontFamily: SANS_SEMI, fontSize: 13, color: colors.inkSoft },

  composerWrap: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, paddingTop: space.sm, paddingHorizontal: space.sm },
  about: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.wash, borderRadius: radius.xs, padding: 6, marginBottom: space.sm },
  aboutThumb: { width: 32, height: 32, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  aboutTxt: { flex: 1, fontFamily: SANS, fontSize: 13, color: colors.ink },
  aboutX: { fontSize: 14, color: colors.muted, paddingHorizontal: 6 },
  sendError: { fontFamily: SANS, fontSize: 13, color: colors.danger, marginBottom: space.xs, paddingHorizontal: space.xs },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  input: { flex: 1, minHeight: 42, maxHeight: 120, borderRadius: 21, borderWidth: 1, borderColor: colors.rule, backgroundColor: colors.bg, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontFamily: SANS, fontSize: 15, color: colors.ink },
  send: { height: 42, paddingHorizontal: 18, borderRadius: 21, backgroundColor: colors.amber, alignItems: 'center', justifyContent: 'center' },
  sendTxt: { fontFamily: SANS_SEMI, fontSize: 14, color: colors.ink },
  closed: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, padding: space.md, alignItems: 'center', gap: space.xs },
  closedTxt: { fontFamily: SANS, fontSize: 14, color: colors.inkSoft, textAlign: 'center' },

  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: space.sm },
  sheetRow: { paddingVertical: 16, paddingHorizontal: space.xl },
  sheetRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  sheetTxt: { fontFamily: SANS, fontSize: 16, color: colors.ink },
})
