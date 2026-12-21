import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

// One cart for the whole marketplace, grouped by shop. Each shop is paid
// separately (the money goes straight to that seller's EcoCash), so checkout
// happens one shop at a time — but buyers can still fill the cart from the
// product grid without opening each shop first.
//
// Shape: { [slug]: { shop: { slug, name, deliveryFee }, items: { [id]: { id, name, price, image, emoji, delivery, qty } } } }
const KEY = 'eoc_cart'
const RECENT_KEY = 'eoc_recent_orders'
const CartContext = createContext(null)

export function CartProvider({ children }) {
  const [groups, setGroups] = useState({})
  const [ready, setReady] = useState(false)

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => { const v = raw ? JSON.parse(raw) : null; if (v && typeof v === 'object') setGroups(v) })
      .catch(() => {})
      .finally(() => setReady(true))
  }, [])

  // Persist after the first load, so a saved cart is never overwritten by {}.
  useEffect(() => {
    if (ready) AsyncStorage.setItem(KEY, JSON.stringify(groups)).catch(() => {})
  }, [groups, ready])

  // Functional updates throughout: quick taps on "+" must never read a stale cart.
  const setQty = useCallback((shop, item, qty) => {
    setGroups((prev) => {
      const next = { ...prev }
      const g = { shop: { slug: shop.slug, name: shop.name, deliveryFee: Number(shop.deliveryFee) || 0 }, items: { ...(prev[shop.slug]?.items || {}) } }
      if (qty <= 0) delete g.items[item.id]
      else g.items[item.id] = { id: item.id, name: item.name, price: Number(item.price) || 0, image: item.image || null, emoji: item.emoji || '🛍️', delivery: item.delivery || [], qty: Math.min(50, qty) }
      if (Object.keys(g.items).length) next[shop.slug] = g
      else delete next[shop.slug]
      return next
    })
  }, [])

  const add = useCallback((shop, item, n = 1) => {
    setGroups((prev) => {
      const cur = prev[shop.slug]?.items?.[item.id]?.qty || 0
      const g = { shop: { slug: shop.slug, name: shop.name, deliveryFee: Number(shop.deliveryFee) || 0 }, items: { ...(prev[shop.slug]?.items || {}) } }
      g.items[item.id] = { id: item.id, name: item.name, price: Number(item.price) || 0, image: item.image || null, emoji: item.emoji || '🛍️', delivery: item.delivery || [], qty: Math.min(50, cur + n) }
      return { ...prev, [shop.slug]: g }
    })
  }, [])

  const clearShop = useCallback((slug) => setGroups((prev) => { const next = { ...prev }; delete next[slug]; return next }), [])

  const value = useMemo(() => {
    const qtyOf = (slug, id) => groups[slug]?.items?.[id]?.qty || 0
    const shopCount = (slug) => Object.values(groups[slug]?.items || {}).reduce((a, i) => a + i.qty, 0)
    const count = Object.keys(groups).reduce((n, slug) => n + shopCount(slug), 0)
    return { groups, setGroups, setQty, add, clearShop, qtyOf, shopCount, count }
  }, [groups, setQty, add, clearShop])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export const useCart = () => useContext(CartContext)

// Orders placed in the last few hours, so the EcoCash number and WhatsApp
// handoff are still there if the buyer closes the confirmation by accident.
const RECENT_MS = 6 * 60 * 60 * 1000
export async function loadRecentOrders() {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) || '[]')
    return Array.isArray(list) ? list.filter((o) => Date.now() - (o.at || 0) < RECENT_MS) : []
  } catch { return [] }
}
export async function saveRecentOrder(order) {
  const list = await loadRecentOrders()
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify([{ ...order, at: Date.now() }, ...list].slice(0, 10))).catch(() => {})
}
export async function forgetRecentOrder(reference) {
  const list = await loadRecentOrders()
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(list.filter((o) => o.reference !== reference))).catch(() => {})
}
