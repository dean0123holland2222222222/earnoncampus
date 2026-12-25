import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import * as Location from 'expo-location'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { api } from '../api'
import { useAuth } from '../auth'
import { CampusPicker, campusName, useCampuses } from '../campuses'
import { distanceKm } from '../geo'
import { searchItems } from '../search'
import { PressScale } from '../motion'
import { CardSkeletons, CategoryStrip, InfoStrip, Photo, ProductCard, StoreHeader, storeStyles } from '../store-ui'
import { colors, radius, space } from '../theme'

// The buyer's home: every item from every open shop in a two-column grid,
// with a search bar and category strip on top — store-style, product first.
// (Search for "stew" and you see every seller's stew, not a list of shop names.)
const PAD = 8
const GAP = 8

export default function MarketplaceScreen({ navigation, route }) {
  const { width } = useWindowDimensions()
  const { seller } = useAuth()
  const [products, setProducts] = useState([])
  const [shops, setShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState(route.params?.q || '')
  const [cat, setCat] = useState(null)
  // Cards rise into place when the shop first opens and when you switch
  // category or campus. Not while typing a search or scrolling: those happen
  // constantly, and cards moving every time would only be in the way.
  const introUntil = useRef(0)
  const showOff = () => { introUntil.current = Date.now() + 700 }
  const pickCat = useCallback((c) => { showOff(); setCat(c) }, [])
  const [loc, setLoc] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [slowStart, setSlowStart] = useState(false)
  // The buyer's campus, remembered on this phone. null = every campus.
  const [campus, setCampusState] = useState(null)
  const [pickingCampus, setPickingCampus] = useState(false)
  const campusList = useCampuses()
  useEffect(() => { AsyncStorage.getItem(CAMPUS_KEY).then((v) => { if (v) setCampusState(v) }).catch(() => {}) }, [])
  const setCampus = (key) => {
    showOff()
    setCampusState(key)
    if (key) AsyncStorage.setItem(CAMPUS_KEY, key).catch(() => {})
    else AsyncStorage.removeItem(CAMPUS_KEY).catch(() => {})
  }

  // A search typed on another screen lands here as a param.
  useEffect(() => { if (route.params?.q !== undefined) setQuery(route.params.q) }, [route.params?.q])

  const firstLoad = useRef(true)
  const load = useCallback(async () => {
    try {
      setError(null)
      const [{ products }, { sellers }] = await Promise.all([api('/products'), api('/sellers')])
      if (firstLoad.current) { firstLoad.current = false; showOff() }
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

  // The campus and category narrow the list; the search then ranks what's left
  // (search.js: typos, any word order, Shona and Ndebele, "under $3"). The
  // narrowed list only changes with the campus, category or location, so the
  // search can reuse its index while the buyer types.
  const narrowed = useMemo(() => {
    let list = products.filter((p) => {
      if (campus && !(p.campuses || []).includes(campus)) return false
      if (cat && p.category !== cat && p.shop.category !== cat) return false
      return true
    })
    if (loc) {
      list = list
        .map((p) => ({ ...p, _dist: distanceKm(loc, { lat: p.shop.lat, lng: p.shop.lng }) }))
        .sort((a, b) => (a._dist ?? Infinity) - (b._dist ?? Infinity))
    }
    return list
  }, [products, cat, loc, campus])
  const { items: filtered, partial } = useMemo(() => searchItems(narrowed, query), [narrowed, query])

  // Campuses that have something on sale, with how many items each.
  const campusCounts = useMemo(() => {
    const counts = {}
    for (const p of products) for (const k of p.campuses || []) counts[k] = (counts[k] || 0) + 1
    return counts
  }, [products])
  const campusShops = useMemo(() => (campus ? shops.filter((s) => (s.campuses || []).includes(campus)) : shops), [shops, campus])

  const cardWidth = Math.floor((width - PAD * 2 - GAP) / 2)
  const searching = Boolean(query.trim() || cat)
  const where = campus || 'campus'
  const title = query.trim() ? `${partial ? 'Close matches for' : 'Results for'} “${query.trim()}”` : cat || (loc && !campus ? 'Near you on campus' : `Everything at ${where}`)

  const openProduct = useCallback((p) => navigation.navigate('Product', { id: p.id }), [navigation])
  const openShop = useCallback((slug) => navigation.navigate('Store', { slug }), [navigation])

  return (
    <View style={storeStyles.page}>
      <StoreHeader query={query} onChangeQuery={setQuery} />
      {loading ? (
        <View style={{ flex: 1, overflow: 'hidden' }} accessible accessibilityLabel="Loading items">
          {slowStart ? (
            <Text style={[storeStyles.muted, { paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.sm }]}>Waking up the server — the first open of the day can take up to a minute.</Text>
          ) : null}
          <CardSkeletons width={cardWidth} gap={GAP} />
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
              <Pressable onPress={() => setPickingCampus(true)} style={styles.campusBar} accessibilityRole="button" accessibilityLabel="Choose your campus">
                <Text style={styles.campusTxt} numberOfLines={1}>
                  📍 {campus ? <Text style={styles.campusOn}>{campusName(campus, campusList)}</Text> : 'All campuses · choose yours'}
                </Text>
                <Text style={styles.campusChev}>▾</Text>
              </Pressable>
              <CategoryStrip active={cat} onPick={pickCat} />
              <InfoStrip>Students and local sellers · Pay the seller by EcoCash · Your order goes to them on WhatsApp</InfoStrip>
              {!searching && campusShops.length ? <ShopsRow shops={campusShops} onOpen={openShop} /> : null}
              <Text style={storeStyles.secTitle}>
                {title}  <Text style={storeStyles.secCount}>{filtered.length} item{filtered.length === 1 ? '' : 's'}</Text>
              </Text>
            </>
          }
          ListEmptyComponent={
            <View style={storeStyles.center}>
              <Text style={styles.emptyTitle}>
                {error ? 'Couldn’t load the shops' : !products.length ? 'Nothing on sale yet' : campus && !searching ? `Nothing at ${campus} yet` : 'No matching items'}
              </Text>
              <Text style={storeStyles.muted}>
                {error || (!products.length ? 'Shops are opening soon.'
                  : campus ? 'Try another word, or look at every campus.' : 'Try another word, or pick “All”.')}
              </Text>
              {!error && !products.length && !seller?.hasShop ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={() => navigation.navigate('StartSelling')}>Selling something? Open a shop</Text> : null}
              {!error && campus && products.length ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={() => setCampus(null)}>See all campuses</Text> : null}
              {error ? <Text style={[storeStyles.link, { marginTop: space.md }]} onPress={() => { setLoading(true); load() }}>Try again</Text> : null}
            </View>
          }
          renderItem={({ item, index }) => (
            <ProductCard
              item={item}
              shop={item.shop}
              width={cardWidth}
              distance={item._dist}
              index={index}
              intro={index < 8 && Date.now() < introUntil.current}
              onOpen={openProduct}
              onOpenShop={openShop}
            />
          )}
        />
      )}
      <CampusPicker
        visible={pickingCampus}
        selected={campus ? [campus] : []}
        onChange={(keys) => setCampus(keys[0] || null)}
        onClose={() => setPickingCampus(false)}
        allLabel="All campuses"
        counts={campusCounts}
        title="Shop at which campus?"
      />
    </View>
  )
}

const CAMPUS_KEY = 'eoc_campus'

function RowGap() { return <View style={{ height: GAP }} /> }

// "Shops on campus": one row of shop tiles above the grid.
const ShopsRow = memo(function ShopsRow({ shops, onOpen }) {
  return (
    <View style={styles.band}>
      <Text style={styles.bandTitle}>Shops on campus</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {shops.map((s) => (
          <PressScale key={s.slug} onPress={() => onOpen(s.slug)} unstable_pressDelay={70} style={{ width: 112 }} accessibilityRole="button">
            <View style={styles.cover}>
              <Photo uri={s.cover} fallback={<Text style={styles.initial}>{(s.businessName || '?').trim().charAt(0).toUpperCase()}</Text>} />
            </View>
            <Text numberOfLines={2} style={styles.shopName}>
              {s.businessName}{s.verified ? <Text style={{ color: colors.success }}> ✓</Text> : null}
            </Text>
            <Text style={styles.shopSub}>{s.category || 'Shop'}</Text>
          </PressScale>
        ))}
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  // Amazon's "Deliver to …" bar, for campus.
  campusBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.head2, paddingHorizontal: space.md, paddingTop: 2, paddingBottom: 8 },
  campusTxt: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, color: '#EDE7E1' },
  campusOn: { fontFamily: 'Inter_600SemiBold', color: colors.onHead },
  campusChev: { color: '#EDE7E1', fontSize: 12, marginLeft: space.sm },
  band: { backgroundColor: colors.surface, paddingVertical: space.md, paddingLeft: space.md, marginTop: space.sm },
  bandTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 18, color: colors.ink, marginBottom: space.sm },
  cover: { width: 112, height: 112, borderRadius: radius.sm, backgroundColor: colors.wash, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: 'Fraunces_600SemiBold', fontSize: 40, color: colors.accent },
  shopName: { fontFamily: 'Inter_600SemiBold', fontSize: 13, lineHeight: 17, color: colors.ink, marginTop: 5 },
  shopSub: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.muted },
  emptyTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, color: colors.ink, marginBottom: space.sm, textAlign: 'center' },
})
