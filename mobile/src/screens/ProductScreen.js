import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { api } from '../api'
import { useAuth } from '../auth'
import { useCart } from '../cart'
import { tintOf } from '../categories'
import { Bump, useFly } from '../motion'
import { askText, openWhatsapp, Photo, ProductCard, ReportModal, StoreHeader, storeStyles, toast, waLink } from '../store-ui'
import { Button, Price } from '../ui'
import { campusName, deliveryCost, deliveryLabel, useCampuses } from '../campuses'
import { colors, radius, space } from '../theme'

const money = (n) => `$${Number(n).toFixed(2)}`

// One item, store-style: big photo, title, seller, big price, quantity,
// "Add to cart" and "Buy now", what it is, and more from the same shop.
export default function ProductScreen({ route, navigation }) {
  const { id } = route.params
  const { add, setQty: setCartQty } = useCart()
  const { seller } = useAuth()
  const campusList = useCampuses()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [qty, setQty] = useState(1)
  const [reporting, setReporting] = useState(false)
  const { fly } = useFly()
  const addRef = useRef(null) // the item leaves from the button: it's always on screen when tapped

  const load = useCallback(() => {
    setError(null)
    api(`/products/${encodeURIComponent(id)}`).then(setData).catch((e) => setError(e))
  }, [id])
  useEffect(() => { load() }, [load])

  const back = navigation.canGoBack() ? () => navigation.goBack() : undefined

  if (error || !data) {
    return (
      <View style={storeStyles.page}>
        <StoreHeader onBack={back} />
        <View style={[storeStyles.center, { flex: 1 }]}>
          {error ? (
            <>
              <Text style={styles.h2}>{error.status === 404 ? 'This item isn’t available' : 'Couldn’t load this item'}</Text>
              <Text style={storeStyles.muted}>{error.status === 404 ? 'It may have sold out or been removed.' : error.message}</Text>
              {error.status !== 404 ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={load}>Try again</Text> : null}
            </>
          ) : <ActivityIndicator color={colors.ink} />}
        </View>
      </View>
    )
  }

  const { product: p, shop, more } = data
  const isService = p.type === 'service'
  const openShop = () => navigation.navigate('Store', { slug: shop.slug })
  const addToCart = (buyNow) => {
    if (buyNow) {
      // You pay for the number on this page, even if some were in the cart already.
      setCartQty(shop, p, qty)
      navigation.navigate('Cart', { checkout: shop.slug })
      return
    }
    add(shop, p, qty)
    if (!fly(addRef, p)) toast(`Added ${qty} to cart`)
  }
  const meta = [shop.location ? `From ${shop.location}` : null, shop.hours || null].filter(Boolean).join('  ·  ')
  const ownShop = seller?.slug && seller.slug === shop.slug
  // In-app chat: the buyer's number stays private (WhatsApp would share it).
  const messageSeller = () => navigation.navigate('Chat', {
    slug: shop.slug, title: shop.name,
    product: { id: p.id, name: p.name, price: p.price, image: p.image || null },
  })

  return (
    <View style={storeStyles.page}>
      <StoreHeader onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl }}>
        <Pressable onPress={openShop} style={styles.crumb}><Text style={storeStyles.link}>‹ More from {shop.name}</Text></Pressable>

        <View style={styles.main}>
          <View style={[styles.imgWrap, { backgroundColor: tintOf(p.category, shop.category) }]}>
            <Photo uri={p.image} fallback={<Text style={{ fontSize: 96 }}>{p.emoji || '🛍️'}</Text>} />
          </View>

          <Text style={styles.title}>{p.name}</Text>
          <Text style={styles.row} onPress={openShop}>
            <Text style={storeStyles.link}>Visit {shop.name}</Text>
            {shop.verified ? <Text style={styles.tick}>  ✓ Verified seller</Text> : null}
          </Text>
          {p.ordered >= 2 ? <Text style={[styles.meta, styles.row]}>{p.ordered} ordered on EarnOnCampus</Text> : null}

          <View style={styles.rule} />
          <Price value={p.price} from={isService} size={32} />
          {p.campuses?.length ? (
            <View style={styles.facts}>
              <Text style={styles.factLabel}>Found at</Text>
              <Text style={styles.factTxt}>{p.campuses.map((k) => campusName(k, campusList)).join('\n')}</Text>
            </View>
          ) : null}
          {p.delivery?.length ? (
            <View style={styles.facts}>
              <Text style={styles.factLabel}>{isService ? 'How' : 'Getting it'}</Text>
              <Text style={styles.factTxt}>
                {p.delivery.map((k) => {
                  const cost = isService ? '' : deliveryCost(k, shop.deliveryFee)
                  return `${deliveryLabel(k)}${cost ? ` · ${cost}` : ''}`
                }).join('\n')}
              </Text>
            </View>
          ) : !isService ? (
            // Older listings, from before sellers chose delivery options.
            <Text style={[styles.meta, styles.row]}>
              {shop.deliveryFee ? `+ ${money(shop.deliveryFee)} delivery` : 'No delivery fee — arrange pickup or drop-off with the seller'}
            </Text>
          ) : null}
          {meta ? <Text style={[styles.meta, styles.row]}>{meta}</Text> : null}
          {!shop.acceptsPayment && !isService ? (
            <Text style={[styles.meta, styles.row, { color: colors.danger }]}>This shop hasn’t set up EcoCash yet — you’ll arrange payment on WhatsApp.</Text>
          ) : null}

          {isService ? (
            <View style={{ marginTop: space.lg }}>
              {!ownShop ? <Button title="Message seller" variant="amber" style={styles.pill} onPress={messageSeller} /> : null}
              {shop.whatsapp
                ? <Button title="Ask on WhatsApp" variant="plain" style={[styles.pill, { marginTop: space.sm }]} onPress={() => openWhatsapp(waLink(shop.whatsapp, askText(p, shop.name)))} />
                : null}
              <Text style={[styles.meta, styles.row]}>This is a service: you and the seller agree the final price before you pay.</Text>
            </View>
          ) : (
            <View style={{ marginTop: space.lg }}>
              <Text style={styles.instock}>Available</Text>
              <View style={styles.qtyRow}>
                <Text style={styles.meta}>Quantity</Text>
                <View style={styles.qty}>
                  <Pressable onPress={() => setQty((q) => Math.max(1, q - 1))} style={styles.qtyBtn} hitSlop={4} accessibilityLabel="Fewer"><Text style={styles.qtyTxt}>−</Text></Pressable>
                  <Bump value={qty}><Text style={styles.qtyNum}>{qty}</Text></Bump>
                  <Pressable onPress={() => setQty((q) => Math.min(20, q + 1))} style={styles.qtyBtn} hitSlop={4} accessibilityLabel="More"><Text style={styles.qtyTxt}>+</Text></Pressable>
                </View>
              </View>
              <View ref={addRef} collapsable={false}>
                <Button title="Add to cart" variant="amber" style={styles.pill} onPress={() => addToCart(false)} />
              </View>
              <Button title="Buy now" variant="buy" style={[styles.pill, { marginTop: space.sm }]} onPress={() => addToCart(true)} />
              {!ownShop ? <Button title="Message seller" variant="plain" style={[styles.pill, { marginTop: space.sm }]} onPress={messageSeller} /> : null}
              <Text style={[styles.meta, styles.row]}>
                You pay the seller directly by EcoCash. Your order goes to them on WhatsApp — EarnOnCampus never holds your money.
              </Text>
            </View>
          )}
        </View>

        {p.description ? (
          <View style={styles.section}>
            <Text style={styles.h2}>About this item</Text>
            <Text style={styles.body}>{p.description}</Text>
          </View>
        ) : null}

        {more.length ? (
          <View style={styles.section}>
            <Text style={styles.h2}>More from {shop.name}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {more.map((m) => (
                <View key={m.id} style={styles.moreCard}>
                  <ProductCard item={m} shop={shop} width={150} hideShop onOpen={() => navigation.push('Product', { id: m.id })} />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <Pressable onPress={() => setReporting(true)} style={styles.section} hitSlop={6}>
          <Text style={styles.meta}>Something wrong with this item? <Text style={storeStyles.link}>Report it</Text></Text>
        </Pressable>
      </ScrollView>
      <ReportModal visible={reporting} slug={shop.slug} productId={p.id} shopName={shop.name} onClose={() => setReporting(false)} />
    </View>
  )
}

const SANS = 'Inter_400Regular'
const SANS_SEMI = 'Inter_600SemiBold'

const styles = StyleSheet.create({
  crumb: { paddingHorizontal: space.md, paddingVertical: space.sm },
  main: { backgroundColor: colors.surface, padding: space.md },
  imgWrap: { width: '100%', aspectRatio: 1, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  title: { fontFamily: 'Inter_500Medium', fontSize: 20, lineHeight: 27, color: colors.ink },
  row: { marginTop: 6 },
  tick: { fontFamily: SANS_SEMI, fontSize: 13, color: colors.success },
  meta: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.rule, marginVertical: space.md },
  facts: { flexDirection: 'row', gap: space.md, marginTop: space.sm },
  factLabel: { width: 76, fontFamily: SANS_SEMI, fontSize: 13, lineHeight: 20, color: colors.ink },
  factTxt: { flex: 1, fontFamily: SANS, fontSize: 13, lineHeight: 20, color: colors.inkSoft },
  instock: { fontFamily: 'Inter_500Medium', fontSize: 17, color: colors.success, marginBottom: space.sm },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  qty: { width: 132, height: 38, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  qtyBtn: { width: 42, height: '100%', alignItems: 'center', justifyContent: 'center' },
  qtyTxt: { fontSize: 18, color: colors.ink },
  qtyNum: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.ink },
  pill: { borderRadius: radius.pill, height: 48 },
  section: { backgroundColor: colors.surface, padding: space.md, marginTop: space.sm },
  h2: { fontFamily: SANS_SEMI, fontSize: 17, color: colors.ink, marginBottom: space.sm, textAlign: 'left' },
  body: { fontFamily: SANS, fontSize: 15, lineHeight: 22, color: colors.inkSoft },
  moreCard: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.rule, borderRadius: radius.xs, overflow: 'hidden' },
})
