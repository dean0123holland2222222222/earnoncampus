import { useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, Image, Pressable, RefreshControl, ScrollView, Text, TextInput, View, StyleSheet, ActivityIndicator } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import * as Location from 'expo-location'
import { api } from '../api'
import { CATEGORIES } from '../categories'
import { distanceKm, formatDistance } from '../geo'
import { colors, radius } from '../theme'

export default function MarketplaceScreen({ navigation }) {
  const [sellers, setSellers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState(null) // null = All
  const [loc, setLoc] = useState(null) // buyer's {lat, lng}

  // Ask for the buyer's location once so we can sort shops by nearest.
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync()
        if (status !== 'granted') return
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced })
        setLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      } catch { /* no location — fall back to A–Z */ }
    })()
  }, [])

  const load = useCallback(async () => {
    try {
      setError(null)
      const { sellers } = await api('/sellers')
      setSellers(sellers)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useFocusEffect(useCallback(() => { load() }, [load]))

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = sellers.filter((s) => {
      if (cat && (s.category || 'Other') !== cat) return false
      if (!q) return true
      return (s.businessName || '').toLowerCase().includes(q) || (s.tagline || '').toLowerCase().includes(q)
    })
    list = list.map((s) => ({ ...s, _dist: loc ? distanceKm(loc, { lat: s.lat, lng: s.lng }) : null }))
    if (loc) list = list.sort((a, b) => (a._dist ?? Infinity) - (b._dist ?? Infinity)) // nearest first
    return list
  }, [sellers, query, cat, loc])

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
  }

  return (
    <FlatList
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      data={filtered}
      keyExtractor={(s) => s.slug}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Text style={styles.h1}>EarnOnCampus</Text>
          <Text style={styles.sub}>{loc ? '📍 Showing shops nearest to you' : 'Shop from sellers near you — pay with EcoCash.'}</Text>

          <View style={styles.searchBox}>
            <Text style={{ fontSize: 16 }}>🔍</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search shops…"
              placeholderTextColor={colors.muted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {query ? <Text onPress={() => setQuery('')} style={styles.clear}>✕</Text> : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 4 }}>
            <Chip label="All" active={!cat} onPress={() => setCat(null)} />
            {CATEGORIES.map((c) => (
              <Chip key={c.key} label={`${c.emoji} ${c.key}`} active={cat === c.key} onPress={() => setCat(cat === c.key ? null : c.key)} />
            ))}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.center}>
          <Text style={{ fontSize: 40 }}>{error ? '😕' : '🛒'}</Text>
          <Text style={styles.empty}>
            {error || (sellers.length === 0 ? 'No shops yet. Be the first to sell!' : 'No shops match your search.')}
          </Text>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => navigation.navigate('Store', { slug: item.slug, name: item.businessName })}
          style={({ pressed }) => [styles.card, { opacity: pressed ? 0.85 : 1 }]}
        >
          {item.cover ? (
            <Image source={{ uri: item.cover }} style={styles.cover} />
          ) : (
            <View style={styles.emojiRow}>
              {(item.sample?.length ? item.sample : ['🛍️']).map((e, i) => (
                <Text key={i} style={{ fontSize: 26, marginRight: 4 }}>{e}</Text>
              ))}
            </View>
          )}
          <View style={styles.cardBody}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.name}>{item.businessName}</Text>
              <Text style={styles.catTag}>{item.category || 'Other'}</Text>
            </View>
            {item.tagline ? <Text style={styles.tagline} numberOfLines={1}>{item.tagline}</Text> : null}
            <View style={styles.metaRow}>
              {item._dist != null
                ? <Text style={styles.distance}>📍 {formatDistance(item._dist)}</Text>
                : item.location ? <Text style={styles.meta}>📍 {item.location}</Text> : <View />}
              <Text style={styles.meta}>{item.productCount} item{item.productCount === 1 ? '' : 's'}</Text>
            </View>
          </View>
        </Pressable>
      )}
    />
  )
}

function Chip({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  h1: { fontSize: 34, fontWeight: '800', color: colors.heading },
  sub: { color: colors.muted, marginTop: 4, fontSize: 15 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, marginTop: 14, marginBottom: 6 },
  searchInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 15, color: colors.text },
  clear: { color: colors.muted, fontSize: 16, paddingHorizontal: 4 },
  chip: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7, marginRight: 8 },
  chipActive: { backgroundColor: colors.heading, borderColor: colors.heading },
  chipTxt: { color: colors.text, fontWeight: '600', fontSize: 13 },
  chipTxtActive: { color: '#fff' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: 12, overflow: 'hidden' },
  cover: { width: '100%', height: 140, backgroundColor: colors.accentSoft },
  emojiRow: { flexDirection: 'row', padding: 16, paddingBottom: 0 },
  cardBody: { padding: 16 },
  name: { fontSize: 18, fontWeight: '700', color: colors.heading, flexShrink: 1 },
  catTag: { fontSize: 11, fontWeight: '700', color: colors.primaryDark, backgroundColor: colors.accentSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  tagline: { color: colors.muted, marginTop: 2 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  meta: { color: colors.muted, fontSize: 13 },
  distance: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  empty: { color: colors.muted, marginTop: 12, textAlign: 'center' },
})
