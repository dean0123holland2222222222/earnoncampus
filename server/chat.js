import crypto from 'node:crypto'
import rateLimit from 'express-rate-limit'
import { db, save, findSellerById, findSellerBySlug, hasShop, isStoreLive, orders, products, reports } from './db.js'
import { requireAuth } from './auth.js'

// ════════════════════════ MESSAGES (buyer ↔ shop chat) ════════════════════════
// One conversation per buyer account and shop, started by the buyer from a
// product, a shop or an order, or by the seller from an app order. Text only.
// The app polls for new messages: there are no push notifications yet, so a
// seller only sees a message when they open the app.
//
// Everything lives in the same JSON document as the rest of the data, so each
// message is capped in length and each conversation keeps its latest messages.

const MAX_TEXT = 1000
const MAX_KEPT = 300 // older messages beyond this are dropped
const FIRST_PAGE = 100 // messages sent when a conversation is opened
const HOUR = 60 * 60 * 1000
const MAX_NEW_PER_HOUR = 20 // new conversations one account may start
export const CHAT_REPORT_REASONS = ['scam', 'harassment', 'offensive', 'spam', 'other']

const conversations = () => (db.data.conversations ||= [])
const newId = () => crypto.randomBytes(8).toString('hex')

// Keep line breaks (people write addresses and lists) but not walls of blank lines.
function cleanText(v) {
  return String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT)
}

const roleOf = (c, account) => (c.buyerId === account.id ? 'buyer' : c.sellerId === account.id ? 'seller' : null)
const otherRole = (role) => (role === 'buyer' ? 'seller' : 'buyer')
const newConversation = (t) => ({ id: newId(), buyerId: t.buyerId, sellerId: t.sellerId, createdAt: Date.now(), messages: [], read: {}, blocked: {} })
const existing = (buyerId, sellerId) => conversations().find((c) => c.buyerId === buyerId && c.sellerId === sellerId)

// Messages are in time order, so count back from the newest until one is read.
function unreadFor(c, role) {
  const since = c.read?.[role] || 0
  let n = 0
  for (let i = c.messages.length - 1; i >= 0 && c.messages[i].at > since; i--) {
    if (c.messages[i].from !== role) n++
  }
  return n
}

// Can `role` send in this conversation, and if not, what to tell them.
function status(c, role) {
  const shop = findSellerById(c.sellerId)
  const buyer = findSellerById(c.buyerId)
  const blockedByMe = Boolean(c.blocked?.[role])
  const blockedByThem = Boolean(c.blocked?.[otherRole(role)])
  let reason = null
  if (!shop || !hasShop(shop) || !buyer) reason = 'This account has been closed.'
  else if (shop.suspended) reason = 'This shop isn’t available right now.'
  else if (buyer.suspended) reason = 'This account can’t send messages right now.'
  else if (blockedByMe) reason = 'You blocked this chat. Unblock it to send messages.'
  else if (blockedByThem) reason = 'You can’t reply to this conversation.'
  return { shop, buyer, blockedByMe, canSend: !reason, reason }
}

function header(c, role) {
  const { shop, buyer, blockedByMe, canSend, reason } = status(c, role)
  const open = shop && hasShop(shop)
  return {
    id: c.id,
    role,
    title: role === 'buyer' ? (open ? shop.businessName : 'A shop that has closed') : (buyer?.name || 'A buyer'),
    // Buyers get a link back to the shop while it's open.
    slug: role === 'buyer' && open && isStoreLive(shop) ? shop.slug : null,
    blockedByMe,
    canSend,
    reason,
    // When the other side last opened the chat, for "Seen" under your message.
    seenAt: c.read?.[otherRole(role)] || 0,
  }
}

function publicMessage(m, role) {
  return { id: m.id, mine: m.from === role, text: m.text, at: m.at, product: m.product || null, order: m.order || null }
}

function row(c, role) {
  const h = header(c, role)
  const last = c.messages[c.messages.length - 1]
  let product = null // the latest item asked about, shown beside the name
  for (let i = c.messages.length - 1; i >= 0 && !product; i--) product = c.messages[i].product || null
  return {
    id: c.id,
    role,
    title: h.title,
    product: product ? { id: product.id, name: product.name, image: product.image || null } : null,
    last: last ? { text: last.text, at: last.at, mine: last.from === role } : null,
    unread: unreadFor(c, role),
    canSend: h.canSend,
    blockedByMe: h.blockedByMe,
  }
}

// Who a new message goes to: a shop (by slug, or the shop an order came from),
// or — for a seller — the buyer behind one of their app orders.
function target(me, { slug, orderId } = {}) {
  if (orderId) {
    const o = orders().find((x) => x.id === String(orderId))
    if (o && o.sellerId === me.id) {
      // Only orders placed in the app carry the buyer's account; web-link
      // orders were made by guests.
      const buyer = o.buyerId ? findSellerById(o.buyerId) : null
      if (!buyer) return { status: 400, error: 'This order came from your web shop link, so the buyer has no account to message. Use the phone number on the order.' }
      if (buyer.id === me.id) return { status: 400, error: 'This is your own order.' }
      return { role: 'seller', buyerId: buyer.id, sellerId: me.id, title: buyer.name || 'A buyer', order: o }
    }
    if (o && o.buyerId === me.id) {
      const shop = findSellerById(o.sellerId)
      if (!shop || !hasShop(shop) || o.shopDeleted) return { status: 404, error: 'This shop has closed.' }
      if (shop.id === me.id) return { status: 400, error: 'This is your own shop.' }
      return { role: 'buyer', buyerId: me.id, sellerId: shop.id, title: shop.businessName, order: o }
    }
    return { status: 404, error: 'Order not found.' }
  }
  const shop = findSellerBySlug(String(slug || ''))
  if (!shop || !hasShop(shop)) return { status: 404, error: 'Shop not found.' }
  if (shop.id === me.id) return { status: 400, error: 'This is your own shop.' }
  return { role: 'buyer', buyerId: me.id, sellerId: shop.id, title: shop.businessName }
}

// The item a message is about, copied in so the chat still makes sense after
// the listing changes or is deleted. Only the shop's own items qualify.
function productSnapshot(productId, sellerId) {
  if (!productId) return null
  const p = products().find((x) => x.id === String(productId) && x.sellerId === sellerId)
  return p ? { id: p.id, name: p.name, price: p.price, image: p.image || null } : null
}

function append(c, role, text, { product, order } = {}) {
  const last = c.messages[c.messages.length - 1]
  // Strictly increasing times, so "messages after T" never skips one.
  const m = { id: newId(), from: role, text, at: Math.max(Date.now(), (last?.at || 0) + 1) }
  if (product) m.product = product
  if (order) m.order = { id: order.id, reference: order.reference }
  c.messages.push(m)
  if (c.messages.length > MAX_KEPT) c.messages.splice(0, c.messages.length - MAX_KEPT)
  c.lastAt = m.at
  ;(c.read ||= {})[role] = m.at // replying means you've seen what came before
  return m
}

// Post a message about an order on the buyer's behalf ("I've paid"), so the
// seller gets an unread message for it. Returns the conversation id, or null
// when this chat can't take it (blocked, shop closed). The caller saves.
export function postOrderMessage(buyer, order, text) {
  const t = target(buyer, { orderId: order.id })
  if (t.error || t.role !== 'buyer') return null
  const c = existing(t.buyerId, t.sellerId) || newConversation(t)
  if (!status(c, 'buyer').canSend) return null
  if (!conversations().includes(c)) conversations().push(c)
  // Unlike typing a reply, this doesn't mean the buyer has read the chat.
  const read = c.read?.buyer || 0
  append(c, 'buyer', cleanText(text), { order })
  c.read.buyer = read
  return c.id
}

// New-conversation budget per account, kept in memory (a restart resets it,
// which is fine for an anti-spam limit).
const starts = new Map()
function allowStart(accountId) {
  const now = Date.now()
  const recent = (starts.get(accountId) || []).filter((t) => now - t < HOUR)
  if (recent.length >= MAX_NEW_PER_HOUR) return false
  recent.push(now)
  starts.set(accountId, recent)
  return true
}

// Deleting an account deletes its conversations, for both sides. Reports keep
// the reason (moderation history) but not the deleted messages.
export function deleteConversationsFor(accountId) {
  const list = conversations()
  const gone = new Set()
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].buyerId === accountId || list[i].sellerId === accountId) {
      gone.add(list[i].id)
      list.splice(i, 1)
    }
  }
  for (const r of reports()) {
    if (r.conversationId && gone.has(r.conversationId)) { r.transcript = []; r.transcriptDeleted = true }
  }
  return gone.size
}

export function mountChat(app) {
  // The app polls these, and a whole campus shares one IP, so they're exempt
  // from the global per-IP limit (see index.js) and counted per account here.
  // Requests without a valid login are still capped per IP: only failed
  // requests count towards that one.
  const ipGuard = rateLimit({
    windowMs: 60 * 1000, max: 60, skipSuccessfulRequests: true,
    standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again.' },
  })
  const perAccount = (max, error) => rateLimit({
    windowMs: 60 * 1000, max,
    keyGenerator: (req) => `account:${req.seller.id}`,
    standardHeaders: true, legacyHeaders: false,
    message: { error },
  })
  const readLimit = perAccount(150, 'Too many requests. Please slow down and try again.')
  const sendLimit = perAccount(30, 'You’re sending messages too fast. Wait a moment and try again.')

  app.use('/api/me/conversations', ipGuard)

  // Total unread messages, for the badge on the Inbox tab.
  app.get('/api/me/conversations/unread', requireAuth, readLimit, (req, res) => {
    let unread = 0
    for (const c of conversations()) {
      const role = roleOf(c, req.seller)
      if (role) unread += unreadFor(c, role)
    }
    res.json({ unread })
  })

  // The inbox: every conversation this account is in, as buyer or as a shop.
  app.get('/api/me/conversations', requireAuth, readLimit, (req, res) => {
    const list = []
    for (const c of conversations()) {
      const role = roleOf(c, req.seller)
      if (role) list.push(row(c, role))
    }
    list.sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0))
    res.json({ conversations: list.slice(0, 200) })
  })

  // "Message this shop" / "Message about this order": find the conversation it
  // would go to (or none yet) without creating anything.
  app.get('/api/me/conversations/find', requireAuth, readLimit, (req, res) => {
    const t = target(req.seller, req.query)
    if (t.error) return res.status(t.status).json({ error: t.error })
    const c = existing(t.buyerId, t.sellerId)
    res.json({ id: c?.id || null, title: t.title, role: t.role })
  })

  // Send the first message to someone: creates the conversation if needed.
  app.post('/api/me/conversations', requireAuth, sendLimit, async (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {}
    const text = cleanText(b.text)
    if (!text) return res.status(400).json({ error: 'Type a message first.' })
    const t = target(req.seller, b)
    if (t.error) return res.status(t.status).json({ error: t.error })

    let c = existing(t.buyerId, t.sellerId)
    const isNew = !c
    if (isNew) {
      // A new chat needs an open shop; an existing one carries on (status()).
      if (t.role === 'buyer' && !isStoreLive(findSellerById(t.sellerId))) return res.status(404).json({ error: 'This shop isn’t open right now.' })
      c = newConversation(t)
    }
    const st = status(c, t.role)
    if (!st.canSend) return res.status(403).json({ error: st.reason })
    if (isNew) {
      if (!allowStart(req.seller.id)) return res.status(429).json({ error: 'You’ve started a lot of new chats. Please try again later.' })
      conversations().push(c)
    }
    // The app lets people remove the "About: order …" tag before sending.
    const order = b.attachOrder === false ? null : t.order
    const m = append(c, t.role, text, { product: productSnapshot(b.productId, t.sellerId), order })
    await save()
    res.json({ conversation: header(c, t.role), message: publicMessage(m, t.role) })
  })

  // Open a conversation (or poll it with ?after=<time of the newest message you
  // have>). Opening it marks it read.
  app.get('/api/me/conversations/:id', requireAuth, readLimit, async (req, res) => {
    const c = conversations().find((x) => x.id === req.params.id)
    const role = c && roleOf(c, req.seller)
    if (!role) return res.status(404).json({ error: 'Conversation not found.' })
    const after = Number(req.query.after) || 0
    const list = after ? c.messages.filter((m) => m.at > after) : c.messages.slice(-FIRST_PAGE)
    const newest = c.messages[c.messages.length - 1]?.at || 0
    if (newest > (c.read?.[role] || 0)) {
      ;(c.read ||= {})[role] = newest
      await save()
    }
    res.json({ conversation: header(c, role), messages: list.map((m) => publicMessage(m, role)) })
  })

  app.post('/api/me/conversations/:id/messages', requireAuth, sendLimit, async (req, res) => {
    const c = conversations().find((x) => x.id === req.params.id)
    const role = c && roleOf(c, req.seller)
    if (!role) return res.status(404).json({ error: 'Conversation not found.' })
    const text = cleanText(req.body?.text)
    if (!text) return res.status(400).json({ error: 'Type a message first.' })
    const st = status(c, role)
    if (!st.canSend) return res.status(403).json({ error: st.reason })
    const m = append(c, role, text, { product: productSnapshot(req.body?.productId, c.sellerId) })
    await save()
    res.json({ conversation: header(c, role), message: publicMessage(m, role) })
  })

  // Block (or unblock) the other side: neither of you can send while it's on.
  app.post('/api/me/conversations/:id/block', requireAuth, sendLimit, async (req, res) => {
    const c = conversations().find((x) => x.id === req.params.id)
    const role = c && roleOf(c, req.seller)
    if (!role) return res.status(404).json({ error: 'Conversation not found.' })
    ;(c.blocked ||= {})[role] = req.body?.block !== false
    await save()
    res.json({ conversation: header(c, role) })
  })

  // Report a conversation. The operator gets the recent messages with it, since
  // there is nothing else to judge a chat by.
  app.post('/api/me/conversations/:id/report', requireAuth, sendLimit, async (req, res) => {
    const c = conversations().find((x) => x.id === req.params.id)
    const role = c && roleOf(c, req.seller)
    if (!role) return res.status(404).json({ error: 'Conversation not found.' })
    const shop = findSellerById(c.sellerId)
    const buyer = findSellerById(c.buyerId)
    const reason = String(req.body?.reason || 'other')
    reports().push({
      id: newId(),
      kind: 'chat',
      sellerId: c.sellerId,
      shop: shop?.businessName || '(closed shop)',
      productId: '',
      conversationId: c.id,
      reportedBy: role, // 'buyer' reported the shop, or 'seller' reported the buyer
      buyerName: buyer?.name || '',
      buyerEmail: buyer?.email || '',
      transcript: c.messages.slice(-30).map((m) => ({ from: m.from, text: m.text, at: m.at })),
      reason: CHAT_REPORT_REASONS.includes(reason) ? reason : 'other',
      detail: String(req.body?.detail || '').replace(/\s+/g, ' ').trim().slice(0, 500),
      status: 'open',
      createdAt: Date.now(),
    })
    await save()
    console.warn(`Chat reported (${role} side) in conversation ${c.id}`)
    res.json({ received: true })
  })
}
