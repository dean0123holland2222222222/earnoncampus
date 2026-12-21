import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { useAuth } from '../auth'
import { useCart } from '../cart'
import { Appear, PressScale } from '../motion'
import { CardSkeletons, ProductCard, ReportModal, StoreHeader, storeStyles } from '../store-ui'
import { colors, radius, space } from '../theme'

const money = (n) => `$${Number(n).toFixed(2)}`
const PAD = 8
const GAP = 8

// One shop: its banner, then its items in the same card grid as the home
// screen. Items go into the shared cart; the bar at the bottom jumps straight
// to this shop's checkout.
export default function StoreScreen({ route, navigation }) {
  const { slug } = route.params
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const { shopCount } = useCart()
  const { seller } = useAuth()
  const [store, setStore] = useState(null)
  const [error, setError] = useState(null)
  const [reporting, setReporting] = useState(false)

  const introUntil = useRef(0) // the first cards rise into place, once
  const openProduct = useCallback((p) => navigation.navigate('Product', { id: p.id }), [navigation])

  const load = useCallback(() => {
    setError(null)
    api(`/store/${encodeURIComponent(slug)}`).then((s) => { introUntil.current = Date.now() + 700; setStore(s) }).catch((e) => setError(e))
  }, [slug])
  useEffect(() => { load() }, [load])

  const back = navigation.canGoBack() ? () => navigation.goBack() : undefined
  const cardWidth = Math.floor((width - PAD * 2 - GAP) / 2)

  if (!store && !error) {
    return (
      <View style={storeStyles.page}>
        <StoreHeader onBack={back} />
        <View style={{ flex: 1, overflow: 'hidden' }} accessible accessibilityLabel="Loading shop"><CardSkeletons width={cardWidth} gap={GAP} /></View>
      </View>
    )
  }

  if (error) {
    return (
      <View style={storeStyles.page}>
        <StoreHeader onBack={back} />
        <View style={[storeStyles.center, { flex: 1 }]}>
          <Text style={styles.h2}>{error.status === 404 ? 'This shop isn’t open right now' : 'Couldn’t load this shop'}</Text>
          <Text style={storeStyles.muted}>{error.status === 404 ? 'It may be closed or no longer selling.' : error.message}</Text>
          {error.status !== 404 ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={load}>Try again</Text> : null}
        </View>
      </View>
    )
  }

  const biz = store.business
  const shop = { slug, name: biz.name, deliveryFee: biz.deliveryFee, whatsapp: biz.whatsapp, verified: biz.verified }
  const inCart = shopCount(slug)
  const meta = [biz.location, biz.hours, biz.deliveryFee ? `Delivery ${money(biz.deliveryFee)}` : null].filter(Boolean).join('  ·  ')

  return (
    <View style={storeStyles.page}>
      <StoreHeader onBack={back} />
      <FlatList
        data={store.menu}
        numColumns={2}
        keyExtractor={(p) => p.id}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: PAD }}
        ItemSeparatorComponent={RowGap}
        contentContainerStyle={{ paddingBottom: inCart ? 110 : space.xxxl }}
        ListHeaderComponent={
          <>
            <View style={styles.banner}>
              <Text style={styles.name}>{biz.name}</Text>
              {biz.tagline ? <Text style={styles.tagline}>{biz.tagline}</Text> : null}
              {meta ? <Text style={styles.meta}>{meta}</Text> : null}
              {biz.verified ? <Text style={styles.verified}>✓ Verified seller — ID checked by EarnOnCampus</Text> : null}
              {!biz.acceptsPayment ? <Text style={[styles.meta, { color: colors.danger }]}>This shop hasn’t set up EcoCash yet — you’ll arrange payment on WhatsApp.</Text> : null}
              {seller?.slug !== slug ? (
                <Pressable onPress={() => navigation.navigate('Chat', { slug, title: biz.name })} style={styles.msgBtn} hitSlop={4}>
                  <Text style={styles.msgTxt}>Message the seller</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={storeStyles.secTitle}>
              Items  <Text style={storeStyles.secCount}>{store.menu.length}</Text>
            </Text>
          </>
        }
        ListEmptyComponent={<View style={storeStyles.center}><Text style={storeStyles.muted}>No items yet.</Text></View>}
        ListFooterComponent={
          <Pressable onPress={() => setReporting(true)} style={styles.report} hitSlop={8}>
            <Text style={styles.meta}>Something wrong with this shop? <Text style={storeStyles.link}>Report it</Text></Text>
          </Pressable>
        }
        renderItem={({ item, index }) => (
          <ProductCard item={item} shop={shop} width={cardWidth} hideShop index={index} intro={index < 8 && Date.now() < introUntil.current} onOpen={openProduct} />
        )}
      />

      {inCart > 0 ? (
        <Appear from={28} style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
          <Text style={styles.barTxt} numberOfLines={1}>
            <Text style={{ fontFamily: 'Inter_600SemiBold' }}>{inCart} item{inCart === 1 ? '' : 's'}</Text> from {biz.name}
          </Text>
          <PressScale onPress={() => navigation.navigate('Cart', { checkout: slug })} style={styles.barBtn} accessibilityRole="button">
            <Text style={styles.barBtnTxt}>Go to checkout</Text>
          </PressScale>
        </Appear>
      ) : null}

      <ReportModal visible={reporting} slug={slug} shopName={biz.name} onClose={() => setReporting(false)} />
    </View>
  )
}

function RowGap() { return <View style={{ height: GAP }} /> }

const SANS = 'Inter_400Regular'

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.surface, padding: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule, gap: 4 },
  name: { fontFamily: 'Fraunces_600SemiBold', fontSize: 26, lineHeight: 31, color: colors.ink },
  tagline: { fontFamily: SANS, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  meta: { fontFamily: SANS, fontSize: 13, lineHeight: 19, color: colors.muted },
  verified: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.success },
  h2: { fontFamily: 'Inter_600SemiBold', fontSize: 17, color: colors.ink, marginBottom: space.sm, textAlign: 'center' },
  report: { padding: space.xl, alignItems: 'center' },
  msgBtn: { alignSelf: 'flex-start', marginTop: space.sm, height: 36, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.rule, alignItems: 'center', justifyContent: 'center' },
  msgTxt: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.ink },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule, paddingTop: space.md, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md },
  barTxt: { flex: 1, fontFamily: SANS, fontSize: 14, color: colors.ink },
  barBtn: { height: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.amber, alignItems: 'center', justifyContent: 'center' },
  barBtnTxt: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.ink },
})
