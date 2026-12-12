import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import * as Location from 'expo-location'
import { api } from '../api'
import { distanceKm } from '../geo'
import { CategoryStrip, InfoStrip, ProductCard, StoreHeader, storeStyles } from '../store-ui'
import { colors, radius, space } from '../theme'

// The buyer's home: every item from every open shop in a two-column grid,
// with a search bar and category strip on top — store-style, product first.
// (Search for "stew" and you see every seller's stew, not a list of shop names.)
const PAD = 8
const GAP = 8

export default function MarketplaceScreen({ navigation, route }) {
  const { width } = useWindowDimensions()
  const [products, setProducts] = useState([])
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState(route.params?.q || '')
  const [cat, setCat] = useState(null)
  const [loc, setLoc] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [slowStart, setSlowStart] = useState(false)

  // A search typed on another screen lands here as a param.
  useEffect(() => { if (route.params?.q !== undefined) setQuery(route.params.q) }, [route.params?.q])

  const load = useCallback(async () => {
    try {
      setError(null)
      const [{ products }, { sellers }] = await Promise.all([api('/products'), api('/sellers')])
      setProducts(products)
      setShops(sellers)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(useCallback(() => { load() }, [load]))

  // The free backend naps, so a first load can genuinely take ~30-60s. A bare
  // spinner for that long reads as a hang and gets the app uninstalled.
  useEffect(() => {
    if (!loading) return
    const t = setTimeout(() => setSlowStart(true), 4000)
    return () => clearTimeout(t)
  }, [loading])

  // Ask for location once so nearby sellers' items come first.
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync()
        if (status !== 'granted') return
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced })
        setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      } catch { /* no location — newest first */ }
    })()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = products.filter((p) => {
      if (cat && p.category !== cat && p.shop.category !== cat) return false
      if (!q) return true
      return [p.name, p.description, p.category, p.shop.name].some((t) => String(t || '').toLowerCase().includes(q))
    })
    if (loc) {
      list = list
        .map((p) => ({ ...p, _dist: distanceKm(loc, { lat: p.shop.lat, lng: p.shop.lng }) }))
        .sort((a, b) => (a._dist ?? Infinity) - (b._dist ?? Infinity))
    }
    return list
  }, [products, query, cat, loc])

  const cardWidth = Math.floor((width - PAD * 2 - GAP) / 2)
  const searching = Boolean(query.trim() || cat)
  const title = query.trim() ? `Results for “${query.trim()}”` : cat || (loc ? 'Near you on campus' : 'Everything on campus')

  const openProduct = useCallback((p) => navigation.navigate('Product', { id: p.id }), [navigation])
  const openShop = useCallback((slug) => navigation.navigate('Store', { slug }), [navigation])

  return (
    <View style={storeStyles.page}>
      <StoreHeader query={query} onChangeQuery={setQuery} />
      {loading ? (
        <View style={[storeStyles.center, { flex: 1 }]}>
          <ActivityIndicator color={colors.ink} />
          {slowStart ? (
            <Text style={[storeStyles.muted, { marginTop: space.md }]}>Waking up the server — the first open of the day can take up to a minute.</Text>
          ) : null}
        </View>
      ) : (
        <FlatList
          data={filtered}
          numColumns={2}
          keyExtractor={(p) => p.id}
          columnWrapperStyle={{ gap: GAP, paddingHorizontal: PAD }}
          ItemSeparatorComponent={RowGap}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load() }} tintColor={colors.muted} />}
          ListHeaderComponent={
            <>
              <CategoryStrip active={cat} onPick={setCat} />
              <InfoStrip>Buy from students on campus · Pay the seller by EcoCash · Your order goes to them on WhatsApp</InfoStrip>
              {!searching && shops.length ? <ShopsRow shops={shops} onOpen={openShop} /> : null}
              <Text style={storeStyles.secTitle}>
                {title}  <Text style={storeStyles.secCount}>{filtered.length} item{filtered.length === 1 ? '' : 's'}</Text>
              </Text>
            </>
          }
          ListEmptyComponent={
            <View style={storeStyles.center}>
              <Text style={styles.emptyTitle}>{error ? 'Couldn’t load the shops' : products.length ? 'No matching items' : 'Nothing on sale yet'}</Text>
              <Text style={storeStyles.muted}>
                {error || (products.length ? 'Try another word, or pick “All”.' : 'Shops are opening soon. Selling something? Open the Sell tab.')}
              </Text>
              {error ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={() => { setLoading(true); load() }}>Try again</Text> : null}
            </View>
          }
          renderItem={({ item }) => (
            <ProductCard
              item={item}
              shop={item.shop}
              width={cardWidth}
              distance={item._dist}
              onOpen={() => openProduct(item)}
              onOpenShop={() => openShop(item.shop.slug)}
            />
          )}
        />
      )}
    </View>
  )
}

function RowGap() { return <View style={{ height: GAP }} /> }

// "Shops on campus": one row of shop tiles above the grid.
const ShopsRow = memo(function ShopsRow({ shops, onOpen }) {
  return (
    <View style={styles.band}>
      <Text style={styles.bandTitle}>Shops on campus</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {shops.map((s) => (
          <Pressable key={s.slug} onPress={() => onOpen(s.slug)} style={({ pressed }) => [{ width: 112 }, pressed && { opacity: 0.6 }]}>
            <View style={styles.cover}>
              {s.cover
                ? <Image source={{ uri: s.cover }} style={styles.fill} />
                : <Text style={styles.initial}>{(s.businessName || '?').trim().charAt(0).toUpperCase()}</Text>}
            </View>
            <Text numberOfLines={2} style={styles.shopName}>
              {s.businessName}{s.verified ? <Text style={{ color: colors.success }}> ✓</Text> : null}
            </Text>
            <Text style={styles.shopSub}>{s.category || 'Shop'}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  band: { backgroundColor: colors.surface, paddingVertical: space.md, paddingLeft: space.md, marginTop: space.sm },
  bandTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 18, color: colors.ink, marginBottom: space.sm },
  cover: { width: 112, height: 112, borderRadius: radius.sm, backgroundColor: colors.wash, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  initial: { fontFamily: 'Fraunces_600SemiBold', fontSize: 40, color: colors.accent },
  shopName: { fontFamily: 'Inter_600SemiBold', fontSize: 13, lineHeight: 17, color: colors.ink, marginTop: 5 },
  shopSub: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.muted },
  emptyTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, color: colors.ink, marginBottom: space.sm, textAlign: 'center' },
})
