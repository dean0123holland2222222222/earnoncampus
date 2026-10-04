import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, TextInput, View, StyleSheet } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import { api } from '../api'
import { CATEGORIES } from '../categories'
import { distanceKm, formatDistance } from '../geo'
import { Text, Divider } from '../ui'
import { colors, space, radius } from '../theme'

export default function MarketplaceScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const [sellers, setSellers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState(null)
  const [loc, setLoc] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [slowStart, setSlowStart] = useState(false)

  const load = useCallback(async () => {
    try {
      setError(null)
      const { sellers } = await api('/sellers')
      setSellers(sellers)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(useCallback(() => { load() }, [load]))

  // The free backend naps, so a first load can genuinely take ~30-60s. A bare
  // spinner for that long reads as a hang and gets the app uninstalled; after a
  // few seconds, explain the wait.
  useEffect(() => {
    if (!loading) return
    const t = setTimeout(() => setSlowStart(true), 4000)
    return () => clearTimeout(t)
  }, [loading])

  // Ask for location once so we can sort shops by nearest.
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync()
        if (status !== 'granted') return
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced })
        setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      } catch { /* no location — A–Z fallback */ }
    })()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = sellers.filter((s) => {
      if (cat && (s.category || 'Other') !== cat) return false
      if (!q) return true
      return (s.businessName || '').toLowerCase().includes(q) || (s.tagline || '').toLowerCase().includes(q)
    })
    list = list.map((s) => ({ ...s, _dist: loc ? distanceKm(loc, { lat: s.lat, lng: s.lng }) : null }))
    if (loc) list = list.sort((a, b) => (a._dist ?? Infinity) - (b._dist ?? Infinity))
    return list
  }, [sellers, query, cat, loc])

  const openStore = useCallback((slug, name) => navigation.navigate('Store', { slug, name }), [navigation])

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.ink} />
        {slowStart ? (
          <Text variant="caption" center style={{ marginTop: space.md, paddingHorizontal: space.xl }}>
            Waking up the server — the first open of the day can take up to a minute.
          </Text>
        ) : null}
      </View>
    )
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: space.xxxl }}
      data={filtered}
      keyExtractor={(s) => s.slug}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load() }} tintColor={colors.muted} />}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={Divider}
      ListHeaderComponent={
        <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
          <Text variant="title">EarnOnCampus</Text>
          <Text variant="body" style={{ marginTop: space.xs }}>
            {loc ? 'Sellers nearest you.' : 'Buy & sell on campus — pay with EcoCash.'}
          </Text>

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search shops"
            placeholderTextColor={colors.muted}
            selectionColor={colors.accent}
            returnKeyType="search"
            style={styles.search}
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats} keyboardShouldPersistTaps="handled">
            <CatItem label="All" active={!cat} onPress={() => setCat(null)} />
            {CATEGORIES.map((c) => (
              <CatItem key={c.key} label={c.key} active={cat === c.key} onPress={() => setCat(cat === c.key ? null : c.key)} />
            ))}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.center}>
          <Text variant="serifSm" center color={colors.muted}>
            {error || (sellers.length === 0 ? 'No shops yet.\nBe the first to sell.' : 'Nothing matches your search.')}
          </Text>
        </View>
      }
      renderItem={({ item }) => <ShopRow shop={item} onPress={() => openStore(item.slug, item.businessName)} />}
    />
  )
}

const CatItem = memo(function CatItem({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={styles.catItem} hitSlop={8}>
      <Text variant="label" style={{ color: active ? colors.ink : colors.muted }}>{label}</Text>
      <View style={[styles.catRule, { backgroundColor: active ? colors.accent : 'transparent' }]} />
    </Pressable>
  )
})

const ShopRow = memo(function ShopRow({ shop, onPress }) {
  const meta = []
  if (shop._dist != null) meta.push(formatDistance(shop._dist))
  else if (shop.location) meta.push(shop.location)
  meta.push(`${shop.productCount} item${shop.productCount === 1 ? '' : 's'}`)
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.5 }]}>
      <View style={{ flex: 1, paddingRight: shop.cover ? space.lg : 0 }}>
        <Text variant="label" style={{ color: colors.muted }}>{shop.category || 'Shop'}</Text>
        <Text variant="heading" style={{ marginTop: 3 }}>{shop.businessName}</Text>
        {shop.tagline ? <Text variant="body" numberOfLines={1} style={{ marginTop: 3 }}>{shop.tagline}</Text> : null}
        <Text variant="caption" style={{ marginTop: space.sm }}>{meta.join('  ·  ')}</Text>
      </View>
      {shop.cover ? <Image source={{ uri: shop.cover }} style={styles.thumb} /> : null}
    </Pressable>
  )
})

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxxl, backgroundColor: colors.bg, minHeight: 240 },
  header: { paddingHorizontal: space.xl, paddingTop: space.xl, paddingBottom: space.lg },
  search: { fontFamily: 'Inter_400Regular', fontSize: 16, color: colors.ink, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.hairline, marginTop: space.xl },
  cats: { paddingTop: space.lg, paddingRight: space.xl },
  catItem: { marginRight: space.lg, alignItems: 'center' },
  catRule: { height: 2, alignSelf: 'stretch', marginTop: 5 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.lg, paddingHorizontal: space.xl },
  thumb: { width: 60, height: 60, borderRadius: radius.sm, backgroundColor: colors.accentWash },
})
