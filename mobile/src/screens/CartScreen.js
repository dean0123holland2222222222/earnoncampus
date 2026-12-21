import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { useAuth } from '../auth'
import { forgetRecentOrder, loadRecentOrders, useCart } from '../cart'
import { CheckoutModal } from '../checkout'
import AuthScreen from './AuthScreen'
import { Bump, PressScale } from '../motion'
import { PayModal } from '../pay'
import { Photo, StoreHeader, storeStyles } from '../store-ui'
import { Button, Price } from '../ui'
import { colors, radius, space } from '../theme'

const money = (n) => `$${Number(n).toFixed(2)}`
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

// The cart, grouped by shop. Each shop is paid separately by EcoCash, so
// every group has its own "Checkout with …" button.
export default function CartScreen({ navigation, route }) {
  const { groups, setGroups, setQty, clearShop, count } = useCart()
  const { seller } = useAuth()
  const [closed, setClosed] = useState(() => new Set())
  const [checkout, setCheckout] = useState(null)
  const [pending, setPending] = useState(null)
  // Checkout needs an account (your orders are saved to it). Signing in from
  // here remembers which shop you were checking out with and carries on.
  const [signInFor, setSignInFor] = useState(null)
  const [recent, setRecent] = useState([])
  const [paying, setPaying] = useState(null) // an unpaid order, opened from its reminder
  const [refreshing, setRefreshing] = useState(false)
  const groupsRef = useRef(groups)
  groupsRef.current = groups

  // Prices and stock can change after something was added: refresh every shop
  // in the cart whenever the cart opens, so nobody checks out at a stale total.
  const refresh = useCallback(async () => {
    setRecent(await loadRecentOrders())
    const slugs = Object.keys(groupsRef.current)
    const fresh = {}
    const shut = new Set()
    await Promise.all(slugs.map(async (slug) => {
      try { fresh[slug] = await api(`/store/${encodeURIComponent(slug)}`) }
      catch (e) { if (e.status === 404) shut.add(slug) }
    }))
    setClosed(shut)
    setGroups((prev) => {
      const next = { ...prev }
      for (const [slug, data] of Object.entries(fresh)) {
        const g = next[slug]
        if (!g) continue
        const live = Object.fromEntries(data.menu.map((m) => [m.id, m]))
        const items = {}
        for (const [id, it] of Object.entries(g.items)) {
          const m = live[id]
          if (m && m.type !== 'service') items[id] = { ...it, name: m.name, price: m.price, image: m.image || null, emoji: m.emoji, delivery: m.delivery || [] }
        }
        if (Object.keys(items).length) next[slug] = { shop: { slug, name: data.business.name, deliveryFee: Number(data.business.deliveryFee) || 0 }, items }
        else delete next[slug]
      }
      return next
    })
    setRefreshing(false)
  }, [setGroups])

  useFocusEffect(useCallback(() => { refresh() }, [refresh]))

  // "Buy now" and "Go to checkout" arrive here with { checkout: slug }.
  useEffect(() => {
    const slug = route.params?.checkout
    if (!slug) return
    setPending(slug)
    navigation.setParams({ checkout: undefined })
  }, [route.params?.checkout, navigation])

  const openCheckout = useCallback((slug) => {
    const g = groupsRef.current[slug]
    if (!g) return
    if (!seller) { setSignInFor(slug); return }
    setCheckout({ slug, shopName: g.shop.name, deliveryFee: g.shop.deliveryFee, lines: Object.values(g.items) })
  }, [seller])

  useEffect(() => {
    if (pending && groups[pending]) { openCheckout(pending); setPending(null) }
  }, [pending, groups, openCheckout])

  // Signed in (or signed up) from the prompt: go straight on to checkout.
  useEffect(() => {
    if (seller && signInFor) {
      const slug = signInFor
      setSignInFor(null)
      openCheckout(slug)
    }
  }, [seller, signInFor, openCheckout])

  const reloadRecent = () => loadRecentOrders().then(setRecent)
  const messageAbout = (o) => navigation.navigate('Chat', { orderId: o.id, orderRef: o.reference, title: o.shopName })
  const openProduct = (id) => navigation.navigate('Shops', { screen: 'Product', params: { id } })
  const list = Object.values(groups)

  return (
    <View style={storeStyles.page}>
      <StoreHeader />
      <ScrollView
        contentContainerStyle={{ paddingBottom: space.xxxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); refresh() }} tintColor={colors.muted} />}
      >
        <Text style={storeStyles.secTitle}>
          Shopping cart  {count ? <Text style={storeStyles.secCount}>{plural(count, 'item')}</Text> : null}
        </Text>

        {recent.map((o) => (
          <View key={o.reference} style={styles.recent}>
            <View style={{ flex: 1 }}>
              <Text style={styles.recentTitle} numberOfLines={1}>{money(o.total)} to pay {o.shopName}</Text>
              <Text style={styles.link} onPress={async () => { await forgetRecentOrder(o.reference); reloadRecent() }}>Hide this reminder</Text>
            </View>
            <PressScale onPress={() => setPaying(o)} style={styles.payBtn} accessibilityRole="button">
              <Text style={styles.payBtnTxt}>Pay now</Text>
            </PressScale>
          </View>
        ))}

        {!list.length ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Your cart is empty</Text>
            <Text style={storeStyles.muted}>Find something you like and tap “Add to cart”.</Text>
            <Button title="Start shopping" variant="amber" style={styles.pillBtn} onPress={() => navigation.navigate('Shops', { screen: 'Marketplace' })} />
          </View>
        ) : null}

        {list.length > 1 ? (
          <Text style={[styles.meta, { paddingHorizontal: space.md, paddingBottom: space.sm }]}>
            Each shop is paid separately by EcoCash, so you check out one shop at a time.
          </Text>
        ) : null}

        {list.map((g) => {
          const slug = g.shop.slug
          const items = Object.values(g.items)
          const n = items.reduce((a, i) => a + i.qty, 0)
          const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0)
          const isClosed = closed.has(slug)
          return (
            <View key={slug} style={styles.group}>
              <Text style={styles.groupTitle}>
                From <Text style={storeStyles.link} onPress={() => navigation.navigate('Shops', { screen: 'Store', params: { slug } })}>{g.shop.name}</Text>
              </Text>
              {isClosed ? <Text style={[styles.meta, { color: colors.danger }]}>This shop is closed right now, so these items can’t be ordered.</Text> : null}
              {items.map((i) => (
                <View key={i.id} style={styles.line}>
                  <Pressable onPress={() => openProduct(i.id)} style={styles.thumb}>
                    <Photo uri={i.image} fallback={<Text style={{ fontSize: 30 }}>{i.emoji || '🛍️'}</Text>} />
                  </Pressable>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text numberOfLines={2} style={styles.itemName} onPress={() => openProduct(i.id)}>{i.name}</Text>
                    <Price value={i.price} size={18} />
                    <View style={styles.ctl}>
                      <View style={styles.qty}>
                        <Pressable onPress={() => setQty(g.shop, i, i.qty - 1)} style={styles.qtyBtn} hitSlop={4} accessibilityLabel={i.qty === 1 ? 'Remove from cart' : 'Remove one'}>
                          <Text style={styles.qtyTxt}>{i.qty === 1 ? '🗑' : '−'}</Text>
                        </Pressable>
                        <Bump value={i.qty}><Text style={styles.qtyNum}>{i.qty}</Text></Bump>
                        <Pressable onPress={() => setQty(g.shop, i, i.qty + 1)} style={styles.qtyBtn} hitSlop={4} accessibilityLabel="Add one">
                          <Text style={styles.qtyTxt}>+</Text>
                        </Pressable>
                      </View>
                      <Text style={storeStyles.link} onPress={() => setQty(g.shop, i, 0)}>Delete</Text>
                    </View>
                  </View>
                </View>
              ))}
              <View style={styles.sums}>
                <View style={styles.sumRow}><Text style={styles.total}>{plural(n, 'item')}</Text><Text style={styles.total}>{money(subtotal)}</Text></View>
                {/* Items that list delivery options: pick-up or delivery is chosen
                    at checkout. Older listings always pay the shop's fee. */}
                {g.shop.deliveryFee ? (
                  <Text style={styles.meta}>
                    {items.some((i) => i.delivery?.length) ? `Delivery is ${money(g.shop.deliveryFee)} more, if you choose it at checkout.` : `Plus ${money(g.shop.deliveryFee)} delivery.`}
                  </Text>
                ) : null}
              </View>
              {isClosed
                ? <Button title="Remove these items" variant="plain" style={styles.pillBtn} onPress={() => clearShop(slug)} />
                : <Button title={`Checkout with ${g.shop.name}`} variant="amber" style={styles.pillBtn} onPress={() => openCheckout(slug)} />}
            </View>
          )
        })}
      </ScrollView>

      <CheckoutModal
        checkout={checkout}
        onClose={() => { setCheckout(null); reloadRecent() }}
        onPlaced={(slug) => clearShop(slug)}
        onMessage={messageAbout}
      />
      <PayModal order={paying} onClose={() => { setPaying(null); reloadRecent() }} onMessage={paying?.id ? messageAbout : undefined} />

      <SignInModal visible={Boolean(signInFor)} onClose={() => setSignInFor(null)} />
    </View>
  )
}

function SignInModal({ visible, onClose }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[styles.modalHead, { paddingTop: insets.top + space.md }]}>
          <Text style={styles.modalTitle}>Sign in to check out</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close"><Text style={styles.modalClose}>✕</Text></Pressable>
        </View>
        <AuthScreen intent="checkout" embedded />
      </View>
    </Modal>
  )
}

const SANS = 'Inter_400Regular'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  group: { backgroundColor: colors.surface, padding: space.md, marginBottom: space.sm },
  groupTitle: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink, marginBottom: space.xs },
  line: { flexDirection: 'row', gap: space.md, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule },
  thumb: { width: 76, height: 76, borderRadius: radius.xs, backgroundColor: colors.wash, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  itemName: { fontFamily: SANS, fontSize: 14, lineHeight: 19, color: colors.ink },
  ctl: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: 2 },
  qty: { width: 112, height: 34, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  qtyBtn: { width: 36, height: '100%', alignItems: 'center', justifyContent: 'center' },
  qtyTxt: { fontSize: 16, color: colors.ink },
  qtyNum: { fontFamily: SANS_SEMI, fontSize: 15, color: colors.ink },
  sums: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, paddingTop: space.md, marginBottom: space.md },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  total: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink },
  pillBtn: { borderRadius: radius.pill, height: 46, marginTop: space.md },
  meta: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  empty: { alignItems: 'center', padding: space.xxl, gap: space.sm },
  emptyTitle: { fontFamily: SANS_SEMI, fontSize: 19, color: colors.ink },
  recent: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: '#FFF8E6', borderWidth: 1, borderColor: '#F2D58A', borderRadius: radius.md, marginHorizontal: space.md, marginBottom: space.sm, padding: space.md },
  recentTitle: { fontFamily: SANS_SEMI, fontSize: 15, lineHeight: 21, color: colors.ink },
  link: { fontFamily: SANS, fontSize: 13, lineHeight: 20, color: colors.link },
  payBtn: { height: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.buy, alignItems: 'center', justifyContent: 'center' },
  payBtnTxt: { fontFamily: SANS_SEMI, fontSize: 14, color: colors.ink },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.md, backgroundColor: colors.head },
  modalTitle: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.onHead, flex: 1, marginRight: space.md },
  modalClose: { fontSize: 18, color: colors.onHead },
})
