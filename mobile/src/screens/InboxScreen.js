import { useCallback, useRef, useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { api } from '../api'
import { useAuth } from '../auth'
import { shortWhen, useInbox } from '../inbox'
import { PageHeader, Photo, storeStyles } from '../store-ui'
import { Button } from '../ui'
import { colors, radius, space } from '../theme'
import AuthScreen from './AuthScreen'

// The Inbox tab: every conversation you're in, as a buyer and (if you have a
// shop) as a seller, newest first.
export default function InboxScreen({ navigation }) {
  const { seller } = useAuth()
  return (
    <View style={storeStyles.page}>
      <PageHeader title="Messages" />
      {seller ? <Conversations navigation={navigation} /> : (
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          <AuthScreen intent="messages" embedded />
        </View>
      )}
    </View>
  )
}

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'buyer', label: 'Buying' },
  { key: 'seller', label: 'My shop' },
]

function Conversations({ navigation }) {
  const { seller } = useAuth()
  const { setUnread } = useInbox()
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useState('all')
  const busy = useRef(false)

  const load = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const { conversations } = await api('/me/conversations', { auth: true })
      setList(conversations)
      setUnread(conversations.reduce((n, c) => n + c.unread, 0))
      setError(null)
    } catch (e) {
      setError(e.message)
    } finally {
      busy.current = false
      setRefreshing(false)
    }
  }, [setUnread])

  // Keep the list fresh while the tab is on screen.
  useFocusEffect(useCallback(() => {
    load()
    const timer = setInterval(load, 10000)
    return () => clearInterval(timer)
  }, [load]))

  const hasShop = Boolean(seller.hasShop)
  const shown = (list || []).filter((c) => filter === 'all' || c.role === filter)
  const unreadOf = (role) => (list || []).filter((c) => c.role === role).reduce((n, c) => n + c.unread, 0)

  return (
    <FlatList
      data={shown}
      keyExtractor={(c) => c.id}
      contentContainerStyle={{ paddingBottom: space.xxxl, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load() }} tintColor={colors.muted} />}
      ListHeaderComponent={
        <>
          {hasShop ? (
            <View style={s.filters}>
              {FILTERS.map((f) => {
                const on = filter === f.key
                const n = f.key === 'all' ? 0 : unreadOf(f.key)
                return (
                  <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[s.filter, on && s.filterOn]} hitSlop={4}>
                    <Text style={[s.filterTxt, on && s.filterTxtOn]}>{f.label}{n ? `  ${n}` : ''}</Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}
          {error ? <Text style={[storeStyles.muted, { color: colors.danger, padding: space.md }]}>{error}</Text> : null}
        </>
      }
      ListEmptyComponent={
        list === null ? (
          error ? null : <Text style={[storeStyles.muted, { padding: space.xl }]}>Loading your messages…</Text>
        ) : (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>{filter === 'seller' ? 'No messages from buyers yet' : 'No messages yet'}</Text>
            <Text style={storeStyles.muted}>
              {filter === 'seller'
                ? 'When a buyer asks about something in your shop, it shows up here.'
                : 'Ask a seller about anything: open an item and tap “Message seller”. Your phone number stays private.'}
            </Text>
            {filter !== 'seller' ? (
              <Button title="Browse shops" variant="amber" style={s.pill} onPress={() => navigation.navigate('Shops', { screen: 'Marketplace' })} />
            ) : null}
          </View>
        )
      }
      ItemSeparatorComponent={Separator}
      renderItem={({ item }) => (
        <Row c={item} showRole={hasShop && filter === 'all'} onPress={() => navigation.navigate('Chat', { id: item.id, title: item.title })} />
      )}
      ListFooterComponent={list?.length ? (
        <Text style={s.tip}>Agree the price before you pay. EarnOnCampus will never ask for your EcoCash PIN.</Text>
      ) : null}
    />
  )
}

function Separator() { return <View style={s.sep} /> }

function Row({ c, showRole, onPress }) {
  const initial = (c.title || '?').trim().charAt(0).toUpperCase()
  const about = [
    showRole ? (c.role === 'seller' ? 'Your shop' : 'Buying') : null,
    c.product ? c.product.name : null,
    !c.canSend ? (c.blockedByMe ? 'Blocked' : 'Closed') : null,
  ].filter(Boolean).join('  ·  ')
  const unread = c.unread > 0
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.wash }]} accessibilityRole="button" accessibilityLabel={`${c.title}${unread ? `, ${c.unread} unread` : ''}`}>
      <View style={s.avatar}>
        <Photo uri={c.product?.image} fallback={<Text style={s.avatarTxt}>{initial}</Text>} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={s.line}>
          <Text style={[s.title, unread && s.bold]} numberOfLines={1}>{c.title}</Text>
          <Text style={[s.time, unread && { color: colors.accent }]}>{shortWhen(c.last?.at)}</Text>
        </View>
        {about ? <Text style={s.about} numberOfLines={1}>{about}</Text> : null}
        <View style={s.line}>
          <Text style={[s.preview, unread && s.previewUnread]} numberOfLines={1}>
            {c.last?.mine ? 'You: ' : ''}{(c.last?.text || '').replace(/\s+/g, ' ')}
          </Text>
          {unread ? <View style={s.count}><Text style={s.countTxt}>{c.unread > 99 ? '99+' : c.unread}</Text></View> : null}
        </View>
      </View>
    </Pressable>
  )
}

const SANS = 'Inter_400Regular'
const SANS_MED = 'Inter_500Medium'
const SANS_SEMI = 'Inter_600SemiBold'

const s = StyleSheet.create({
  filters: { flexDirection: 'row', gap: space.sm, padding: space.md, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  filter: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.rule },
  filterOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  filterTxt: { fontFamily: SANS_MED, fontSize: 13, color: colors.ink },
  filterTxtOn: { color: colors.onInk },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md, backgroundColor: colors.surface },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.rule, marginLeft: 76 },
  avatar: { width: 52, height: 52, borderRadius: 26, overflow: 'hidden', backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: SANS_SEMI, fontSize: 20, color: colors.inkSoft },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1, fontFamily: SANS_MED, fontSize: 16, color: colors.ink },
  bold: { fontFamily: SANS_SEMI },
  time: { fontFamily: SANS, fontSize: 12, color: colors.muted },
  about: { fontFamily: SANS, fontSize: 12, color: colors.muted, marginTop: 1 },
  preview: { flex: 1, fontFamily: SANS, fontSize: 14, color: colors.inkSoft, marginTop: 2 },
  previewUnread: { color: colors.ink, fontFamily: SANS_MED },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  countTxt: { fontFamily: SANS_SEMI, fontSize: 12, color: colors.onInk },
  empty: { alignItems: 'center', padding: space.xl, gap: space.sm, backgroundColor: colors.surface, margin: space.md, borderRadius: radius.sm },
  emptyTitle: { fontFamily: SANS_SEMI, fontSize: 18, color: colors.ink },
  pill: { borderRadius: radius.pill, height: 44, marginTop: space.sm, alignSelf: 'stretch' },
  tip: { fontFamily: SANS, fontSize: 12, lineHeight: 18, color: colors.muted, textAlign: 'center', padding: space.xl },
})
