import { useEffect, useMemo, useState } from 'react'
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from './api'
import { colors, radius, space } from './theme'

// Every listing says which campus (or campuses) it can be found at, and how
// the buyer gets it.
//
// The campus list comes from the server (GET /api/campuses), so adding a campus
// needs no app update. It's kept on the phone for next time. Until it loads, a
// campus shows as its key: a short name like "CUT", which reads fine anyway.
const STORE_KEY = 'eoc_campuses'
let cache = null
let inflight = null
const listeners = new Set()
const publish = (list) => { cache = list; listeners.forEach((f) => f(list)) }

function loadCampuses() {
  if (inflight) return inflight
  inflight = (async () => {
    if (!cache) {
      try { const raw = await AsyncStorage.getItem(STORE_KEY); if (raw) publish(JSON.parse(raw)) } catch { /* none saved */ }
    }
    try {
      const { campuses } = await api('/campuses')
      publish(campuses)
      AsyncStorage.setItem(STORE_KEY, JSON.stringify(campuses)).catch(() => {})
    } catch {
      inflight = null // offline: try again next time a screen asks
    }
  })()
  return inflight
}

export function useCampuses() {
  const [list, setList] = useState(cache || [])
  useEffect(() => {
    listeners.add(setList)
    if (cache) setList(cache)
    loadCampuses()
    return () => { listeners.delete(setList) }
  }, [])
  return list
}

export function campusName(key, list = cache) {
  return (list || []).find((c) => c.key === key)?.name || key
}

// ── How the buyer gets it ──────────────────────────────────────────────────
export const DELIVERY_OPTIONS = {
  product: [
    { key: 'pickup', label: 'Pick-up', hint: 'The buyer collects it from you' },
    { key: 'campus', label: 'Delivery on campus', hint: 'You bring it to their hostel or class' },
    { key: 'town', label: 'Delivery off campus', hint: 'You deliver in town or nearby' },
    { key: 'courier', label: 'Courier or bus parcel', hint: 'You send it to another town; cost agreed with the buyer' },
  ],
  service: [
    { key: 'meet', label: 'Meet on campus', hint: 'At your place or a spot on campus' },
    { key: 'visit', label: 'Comes to you', hint: 'You go to the buyer' },
    { key: 'online', label: 'Online or by phone', hint: 'Video call, WhatsApp, email' },
  ],
}
const ALL_OPTIONS = [...DELIVERY_OPTIONS.product, ...DELIVERY_OPTIONS.service]
export const deliveryLabel = (key) => ALL_OPTIONS.find((o) => o.key === key)?.label || key
// The shop's delivery fee applies to these; pick-up is free, courier is agreed.
export const FEE_METHODS = ['campus', 'town']
export const ADDRESS_METHODS = ['campus', 'town', 'courier']

// What a method costs the buyer, in words.
export function deliveryCost(key, fee) {
  if (key === 'courier') return 'cost agreed with the seller'
  if (FEE_METHODS.includes(key)) return fee > 0 ? `+$${Number(fee).toFixed(2)}` : 'free'
  if (key === 'pickup') return 'free'
  return ''
}

// ── Campus picker ──────────────────────────────────────────────────────────
// multi:     tick several (a listing); otherwise pick one (the buyer's campus)
// allLabel:  single-pick only: a first row meaning "no campus filter"
// counts:    optional { key: n } shown beside each campus; with `only`, the
//            list is limited to those keys (campuses that have items)
// allowOther: let the seller type a campus that isn't listed
export function CampusPicker({ visible, onClose, selected = [], onChange, multi = false, allLabel, counts, only, allowOther = false, max = 5, title }) {
  const insets = useSafeAreaInsets()
  const campuses = useCampuses()
  const [q, setQ] = useState('')
  useEffect(() => { if (!visible) setQ('') }, [visible])

  const rows = useMemo(() => {
    let list = campuses.map((c) => ({ ...c }))
    // Typed-in campuses (and keys from items) that aren't in the list.
    const extra = [...new Set([...(only || []), ...selected, ...Object.keys(counts || {})])].filter((k) => !list.some((c) => c.key === k))
    list = [...list, ...extra.map((k) => ({ key: k, name: k, town: '' }))]
    if (only) list = list.filter((c) => only.includes(c.key))
    const needle = q.trim().toLowerCase()
    if (needle) list = list.filter((c) => [c.key, c.name, c.town].some((t) => String(t || '').toLowerCase().includes(needle)))
    // Selected first, then those with the most items, then A–Z.
    return list.sort((a, b) =>
      (Number(selected.includes(b.key)) - Number(selected.includes(a.key)))
      || ((counts?.[b.key] || 0) - (counts?.[a.key] || 0))
      || a.name.localeCompare(b.name))
  }, [campuses, only, selected, q, counts])

  const toggle = (key) => {
    if (!multi) { onChange(key ? [key] : []); onClose(); return }
    if (selected.includes(key)) onChange(selected.filter((k) => k !== key))
    else if (selected.length < max) onChange([...selected, key])
  }
  const typed = q.replace(/\s+/g, ' ').trim()
  const canAddTyped = allowOther && typed.length >= 2 && !rows.some((c) => c.key.toLowerCase() === typed.toLowerCase() || c.name.toLowerCase() === typed.toLowerCase())

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[p.wrap, { paddingTop: insets.top + space.md }]}>
        <View style={p.head}>
          <Text style={p.title}>{title || (multi ? 'Where can buyers get it?' : 'Choose your campus')}</Text>
          <Pressable onPress={onClose} hitSlop={12}><Text style={p.done}>{multi ? 'Done' : '✕'}</Text></Pressable>
        </View>
        {multi ? <Text style={p.sub}>Pick every campus where you sell this (up to {max}). {selected.length} chosen.</Text> : null}
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={allowOther ? 'Search, or type a campus that isn’t listed' : 'Search campuses or towns'}
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          style={p.search}
          autoCorrect={false}
        />
        <FlatList
          data={rows}
          keyExtractor={(c) => c.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
          ListHeaderComponent={
            <>
              {allLabel && !q ? (
                <Pressable onPress={() => toggle(null)} style={[p.row, !selected.length && p.rowOn]}>
                  <Text style={[p.name, !selected.length && p.nameOn]}>{allLabel}</Text>
                  {!selected.length ? <Text style={p.tick}>✓</Text> : null}
                </Pressable>
              ) : null}
              {canAddTyped ? (
                <Pressable onPress={() => { toggle(typed); setQ('') }} style={p.row}>
                  <Text style={p.name}>+ Add “{typed}”</Text>
                </Pressable>
              ) : null}
            </>
          }
          ListEmptyComponent={!canAddTyped ? <Text style={p.empty}>{campuses.length || only ? 'No campus matches that.' : 'Loading campuses…'}</Text> : null}
          renderItem={({ item }) => {
            const on = selected.includes(item.key)
            return (
              <Pressable onPress={() => toggle(item.key)} style={({ pressed }) => [p.row, on && p.rowOn, pressed && { opacity: 0.7 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[p.name, on && p.nameOn]}>{item.name}{item.name !== item.key ? <Text style={p.key}>  {item.key}</Text> : null}</Text>
                  {item.town ? <Text style={p.town}>{item.town}{counts?.[item.key] ? `  ·  ${counts[item.key]} item${counts[item.key] === 1 ? '' : 's'}` : ''}</Text>
                    : counts?.[item.key] ? <Text style={p.town}>{counts[item.key]} item{counts[item.key] === 1 ? '' : 's'}</Text> : null}
                </View>
                {on ? <Text style={p.tick}>✓</Text> : null}
              </Pressable>
            )
          }}
        />
      </View>
    </Modal>
  )
}

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'

const p = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'Fraunces_600SemiBold', fontSize: 24, color: colors.ink, flex: 1, marginRight: space.md },
  done: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.accent },
  sub: { fontFamily: SANS, fontSize: 13, color: colors.muted, marginTop: space.xs },
  search: { marginTop: space.md, marginBottom: space.sm, height: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.rule, backgroundColor: colors.surface, paddingHorizontal: space.md, fontFamily: SANS, fontSize: 15, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: space.md, borderRadius: radius.sm, marginBottom: 2 },
  rowOn: { backgroundColor: colors.accentWash },
  name: { fontFamily: SANS_MED, fontSize: 15, color: colors.ink },
  nameOn: { fontFamily: SANS_SEMI, color: colors.accent },
  key: { fontFamily: SANS, fontSize: 13, color: colors.muted },
  town: { fontFamily: SANS, fontSize: 12, color: colors.muted, marginTop: 1 },
  tick: { fontFamily: SANS_SEMI, fontSize: 16, color: colors.accent, marginLeft: space.sm },
  empty: { fontFamily: SANS, fontSize: 14, color: colors.muted, textAlign: 'center', padding: space.xl },
})
