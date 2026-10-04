import 'dotenv/config'
import express from 'express'
import rateLimit from 'express-rate-limit'
import multer from 'multer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendEmail } from './email.js'
import {
  db, save, sellers, products, orders, reports,
  findSellerByEmail, findSellerBySlug, findSellerById,
  productsForSeller, ordersForSeller, isStoreLive,
} from './db.js'
import { hashPassword, verifyPassword, signToken, requireAuth, publicSeller } from './auth.js'
import { moderateListing, suggestListing, aiEnabled } from './ai.js'

const DEFAULT_CATEGORIES = ['Food', 'Drinks', 'Fashion', 'Thrift', 'Beauty', 'Electronics', 'Repairs', 'Tutoring', 'Academic', 'Printing', 'Design', 'Events', 'Airtime', 'Services', 'Other']

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
// Hosted platforms (Render/Railway) put us behind a proxy; trust the first hop
// so rate limiting and client IPs work correctly.
app.set('trust proxy', 1)
app.use(express.json({ limit: '256kb' }))
app.use(express.urlencoded({ extended: true, limit: '256kb' }))

// ── Image uploads (product photos) ──────────────────────────────────────────
// Production → ImageKit (free CDN, reachable in Zimbabwe, no card).
// Local dev  → data/uploads on disk, served from /uploads.
// ImageKit activates when its three env vars are present.
const IMAGEKIT_ENABLED = Boolean(
  process.env.IMAGEKIT_PRIVATE_KEY && process.env.IMAGEKIT_PUBLIC_KEY && process.env.IMAGEKIT_URL_ENDPOINT
)
let imagekit = null
if (IMAGEKIT_ENABLED) {
  const ImageKit = (await import('imagekit')).default
  imagekit = new ImageKit({
    publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
    urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
  })
}

const uploadsDir = path.join(__dirname, '..', 'data', 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })
app.use('/uploads', express.static(uploadsDir))

// Keep the file in memory so we can either push it to ImageKit or write to disk.
// Only real photo formats are allowed: an SVG is a script that browsers execute,
// so letting one through would host an XSS on our own image domain.
const ALLOWED_IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 }, // 6 MB
  fileFilter: (req, file, cb) => cb(null, Boolean(ALLOWED_IMAGE_TYPES[file.mimetype])),
})

// The client controls both the filename and the declared type, so trust neither:
// derive the extension from the bytes themselves.
function sniffExtension(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg'
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png'
  if (buffer.length > 12 && buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return '.webp'
  return null
}

function saveUploadedImage(file) {
  const ext = sniffExtension(file.buffer)
  if (!ext) return Promise.reject(Object.assign(new Error('Unsupported image format'), { status: 400 }))
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`
  if (IMAGEKIT_ENABLED) {
    // `file` accepts a binary Buffer; ImageKit returns the hosted CDN url.
    return imagekit.upload({ file: file.buffer, fileName: name, folder: '/earnoncampus' }).then((res) => res.url)
  }
  // local dev: write to disk and serve from /uploads
  fs.writeFileSync(path.join(uploadsDir, name), file.buffer)
  return Promise.resolve(`${BASE_URL}/uploads/${name}`)
}

// Throttle auth endpoints to slow brute-force / abuse. Keyed by client IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,                  // 20 attempts per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
})

// A campus shares one WiFi gateway, so everyone looks like a single IP: keep the
// global ceiling generous enough that a busy lecture hall never trips it.
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' },
})

// The admin key is the only thing guarding every seller and buyer record, so
// guessing attempts get a tight budget.
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests.' },
})

// These two cost real money per call (Anthropic tokens, ImageKit storage).
const costlyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Please wait a moment before trying that again.' },
})

app.use(globalLimiter)

const PORT = process.env.PORT || 4000
const BASE_URL = process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`

// In production a missing env var must stop the boot, not silently degrade:
// without ImageKit we'd write photos to Render's disk (wiped on every deploy)
// and save localhost URLs into the database that can never be repaired.
if (process.env.NODE_ENV === 'production') {
  if (!IMAGEKIT_ENABLED) throw new Error('IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT are required in production.')
  if (!process.env.PUBLIC_BASE_URL) throw new Error('PUBLIC_BASE_URL is required in production.')
  if (!process.env.ADMIN_KEY) throw new Error('ADMIN_KEY is required in production.')
}

const TRIAL_DAYS = 14
const SUBSCRIPTION_PRICE = 5 // USD / month — what each seller pays the platform
const DAY = 24 * 60 * 60 * 1000

const newId = () => crypto.randomBytes(8).toString('hex')

function slugify(name) {
  return String(name).toLowerCase().trim()
    .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').slice(0, 40) || 'store'
}
function uniqueSlug(name) {
  const base = slugify(name)
  let slug = base, n = 1
  while (findSellerBySlug(slug)) slug = `${base}-${++n}`
  return slug
}

// Sellers type their number every which way — "077 123 4567", "+263 77 123 4567",
// "0771234567". wa.me only accepts bare international digits, and a malformed
// number silently breaks every order handoff for that shop, so normalise here.
function normalizeWhatsapp(input) {
  const digits = String(input ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('263')) return digits
  if (digits.startsWith('0')) return `263${digits.slice(1)}`   // 0771234567 → 263771234567
  if (digits.length === 9) return `263${digits}`               // 771234567  → 263771234567
  return digits                                                // already international
}

function buildWhatsappLink(seller, order) {
  if (!seller.whatsapp) return null
  const lines = order.items.map((i) => `• ${i.qty} x ${i.name} — $${(i.qty * i.price).toFixed(2)}`)
  const msg =
    `*New order — ${seller.businessName}*\n\n` +
    `${lines.join('\n')}\n` +
    (seller.deliveryFee ? `Delivery: $${Number(seller.deliveryFee).toFixed(2)}\n` : '') +
    `*Total: $${order.total.toFixed(2)}*\n` +
    (seller.ecocashNumber ? `I'm paying via EcoCash to ${seller.ecocashNumber}.\n` : '') +
    `\nCustomer: ${order.customer.name}\nPhone: ${order.customer.phone}\n` +
    (order.customer.address ? `Deliver to: ${order.customer.address}\n` : '') +
    (order.customer.note ? `Note: ${order.customer.note}\n` : '') +
    `\nRef: ${order.reference}`
  return `https://wa.me/${seller.whatsapp}?text=${encodeURIComponent(msg)}`
}

function publicProduct(p) {
  return { id: p.id, name: p.name, description: p.description, price: p.price, category: p.category, emoji: p.emoji, image: p.image || null, type: p.type === 'service' ? 'service' : 'product', available: p.available !== false }
}

// ════════════════════════ AUTH ════════════════════════
app.post('/api/auth/register', authLimiter, async (req, res) => {
  const { email, password, businessName } = req.body || {}
  if (!email || !password || !businessName) return res.status(400).json({ error: 'Email, password and business name are required.' })
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' })
  if (findSellerByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists.' })

  const seller = {
    id: newId(),
    email: String(email).trim(),
    passwordHash: await hashPassword(password),
    slug: uniqueSlug(businessName),
    businessName: String(businessName).trim(),
    tagline: '', whatsapp: '', location: '', hours: '', currency: 'USD', deliveryFee: 0, category: 'Other',
    lat: null, lng: null,
    ecocashNumber: '', ecocashName: '',
    planExpiresAt: Date.now() + TRIAL_DAYS * DAY, // free trial
    createdAt: Date.now(),
  }
  sellers().push(seller)
  await save()
  res.json({ token: signToken(seller), seller: publicSeller(seller) })
})

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {}
  const seller = findSellerByEmail(email || '')
  if (!seller || !(await verifyPassword(password || '', seller.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password.' })
  }
  res.json({ token: signToken(seller), seller: publicSeller(seller) })
})

// ── Password reset (6-digit code by email) ──────────────────────────────────
const RESET_CODE_TTL = 15 * 60 * 1000 // 15 minutes

// Step 1: request a code. Always responds the same way so we don't reveal
// which emails have accounts.
app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim()
  const seller = findSellerByEmail(email)
  if (seller) {
    const code = String(crypto.randomInt(100000, 1000000)) // 6 digits
    seller.resetCodeHash = await hashPassword(code)
    seller.resetCodeExpires = Date.now() + RESET_CODE_TTL
    await save()
    await sendEmail({
      to: seller.email,
      subject: 'Your EarnOnCampus password reset code',
      text: `Your password reset code is: ${code}\n\nIt expires in 15 minutes. If you didn't request this, ignore this email.`,
    })
  }
  res.json({ ok: true, message: 'If that email has an account, a reset code has been sent.' })
})

// Step 2: submit code + new password.
app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim()
  const code = String(req.body?.code || '').trim()
  const newPassword = String(req.body?.newPassword || '')
  if (newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' })

  const seller = findSellerByEmail(email)
  if (!seller || !seller.resetCodeHash || !seller.resetCodeExpires || seller.resetCodeExpires < Date.now()) {
    return res.status(400).json({ error: 'This reset code is invalid or has expired. Please request a new one.' })
  }
  if (!(await verifyPassword(code, seller.resetCodeHash))) {
    return res.status(400).json({ error: 'Incorrect code. Please check and try again.' })
  }

  seller.passwordHash = await hashPassword(newPassword)
  delete seller.resetCodeHash
  delete seller.resetCodeExpires
  await save()
  // Log them straight in after a successful reset.
  res.json({ token: signToken(seller), seller: publicSeller(seller) })
})

// ════════════════════════ SELLER (protected) ════════════════════════
app.get('/api/me', requireAuth, (req, res) => {
  res.json({ seller: publicSeller(req.seller), live: isStoreLive(req.seller) })
})

app.put('/api/me', requireAuth, async (req, res) => {
  const s = req.seller
  const b = req.body || {}
  const fields = ['businessName', 'tagline', 'whatsapp', 'location', 'hours', 'currency', 'category', 'ecocashNumber', 'ecocashName']
  for (const f of fields) if (b[f] !== undefined) s[f] = String(b[f]).trim()
  if (b.whatsapp !== undefined) s.whatsapp = normalizeWhatsapp(b.whatsapp)
  if (b.deliveryFee !== undefined) s.deliveryFee = Math.max(0, Number(b.deliveryFee) || 0)
  if (b.lat !== undefined) s.lat = b.lat === null ? null : Number(b.lat)
  if (b.lng !== undefined) s.lng = b.lng === null ? null : Number(b.lng)
  await save()
  res.json({ seller: publicSeller(s), live: isStoreLive(s) })
})

// Delete the seller's account and everything personal in it. Google Play
// requires an in-app path to this, and it must actually erase the data.
// Orders are kept but stripped of personal details: the buyer's own order
// history and the platform's sales totals shouldn't vanish with the shop.
app.delete('/api/me', requireAuth, async (req, res) => {
  const s = req.seller
  const { password } = req.body || {}
  if (!password || !(await verifyPassword(password, s.passwordHash))) {
    return res.status(401).json({ error: 'Please enter your current password to delete your account.' })
  }

  const myProducts = products().filter((p) => p.sellerId === s.id)
  for (const p of myProducts) products().splice(products().indexOf(p), 1)

  for (const o of orders()) {
    if (o.sellerId !== s.id) continue
    o.customer = { name: 'Removed', phone: '', address: '', note: '' }
    o.shopDeleted = true
  }

  sellers().splice(sellers().indexOf(s), 1)
  await save()
  console.log(`Account deleted: ${s.slug} (${myProducts.length} products removed)`)
  res.json({ deleted: true })
})

app.get('/api/me/products', requireAuth, (req, res) => {
  res.json({ products: productsForSeller(req.seller.id) })
})

app.post('/api/me/products', requireAuth, async (req, res) => {
  const { name, description = '', price, category = 'General', emoji = '🛍️', image = '', type = 'product' } = req.body || {}
  if (!name || price === undefined) return res.status(400).json({ error: 'Name and price are required.' })

  const mod = await moderateListing({ name, description, category })
  if (!mod.allowed) {
    return res.status(400).json({ error: `This listing can't be published — it may break EarnOnCampus rules${mod.reason ? ` (${mod.reason})` : ''}. If this is a mistake, edit the wording.` })
  }

  const product = {
    id: newId(), sellerId: req.seller.id,
    name: String(name).trim(), description: String(description).trim(),
    price: Math.max(0, Number(price) || 0), category: String(category).trim() || 'General',
    emoji: String(emoji).trim() || '🛍️', image: image ? String(image).trim() || null : null,
    type: type === 'service' ? 'service' : 'product',
    available: true, createdAt: Date.now(),
  }
  products().push(product)
  await save()
  res.json({ product })
})

// Upload a product photo; returns a public URL to store on a product.
app.post('/api/upload', costlyLimiter, requireAuth, upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image uploaded (must be an image under 6 MB).' })
  try {
    const url = await saveUploadedImage(req.file)
    res.json({ url })
  } catch (err) {
    console.error('upload error:', err.message)
    if (err.status === 400) return res.status(400).json({ error: 'That file is not a JPG, PNG or WebP photo.' })
    res.status(502).json({ error: 'Could not save the photo. Please try again.' })
  }
})

app.put('/api/me/products/:id', requireAuth, async (req, res) => {
  const p = products().find((x) => x.id === req.params.id && x.sellerId === req.seller.id)
  if (!p) return res.status(404).json({ error: 'Product not found.' })
  const b = req.body || {}

  // Moderate the merged text fields before mutating the stored product.
  if (b.name !== undefined || b.description !== undefined || b.category !== undefined) {
    const mod = await moderateListing({
      name: b.name !== undefined ? String(b.name).trim() : p.name,
      description: b.description !== undefined ? String(b.description).trim() : p.description,
      category: b.category !== undefined ? String(b.category).trim() : p.category,
    })
    if (!mod.allowed) {
      return res.status(400).json({ error: `This listing can't be published — it may break EarnOnCampus rules${mod.reason ? ` (${mod.reason})` : ''}. If this is a mistake, edit the wording.` })
    }
  }

  if (b.name !== undefined) p.name = String(b.name).trim()
  if (b.description !== undefined) p.description = String(b.description).trim()
  if (b.price !== undefined) p.price = Math.max(0, Number(b.price) || 0)
  if (b.category !== undefined) p.category = String(b.category).trim() || 'General'
  if (b.emoji !== undefined) p.emoji = String(b.emoji).trim() || '🛍️'
  if (b.image !== undefined) p.image = b.image ? String(b.image).trim() || null : null
  if (b.type !== undefined) p.type = b.type === 'service' ? 'service' : 'product'
  if (b.available !== undefined) p.available = Boolean(b.available)
  await save()
  res.json({ product: p })
})

// AI: draft a description + category from a product name. Returns {} if AI is off.
app.post('/api/me/assist', costlyLimiter, requireAuth, async (req, res) => {
  const name = String(req.body?.name || '').trim()
  if (!name) return res.status(400).json({ error: 'Enter a name first.' })
  const categories = Array.isArray(req.body?.categories) && req.body.categories.length ? req.body.categories : DEFAULT_CATEGORIES
  const suggestion = await suggestListing({ name, categories })
  res.json({ suggestion, enabled: aiEnabled() })
})

app.delete('/api/me/products/:id', requireAuth, async (req, res) => {
  const idx = products().findIndex((x) => x.id === req.params.id && x.sellerId === req.seller.id)
  if (idx === -1) return res.status(404).json({ error: 'Product not found.' })
  products().splice(idx, 1)
  await save()
  res.json({ ok: true })
})

app.get('/api/me/orders', requireAuth, (req, res) => {
  res.json({ orders: ordersForSeller(req.seller.id) })
})

// Seller manually marks an order paid/pending (payments happen via EcoCash off-app).
app.patch('/api/me/orders/:id', requireAuth, async (req, res) => {
  const order = orders().find((o) => o.id === req.params.id && o.sellerId === req.seller.id)
  if (!order) return res.status(404).json({ error: 'Order not found.' })
  const status = req.body?.status === 'paid' ? 'paid' : 'pending'
  order.status = status
  await save()
  res.json({ order })
})

// ════════════════════════ SUBSCRIPTION (seller pays the platform via EcoCash) ════════════════════════
// Manual EcoCash: the seller sends the fee to the operator's EcoCash number and
// sends proof on WhatsApp; the operator then activates them (admin endpoint below).
const OPERATOR_ECOCASH = process.env.OPERATOR_ECOCASH_NUMBER || ''
const OPERATOR_WHATSAPP = process.env.OPERATOR_WHATSAPP || ''

app.get('/api/me/subscription', requireAuth, (req, res) => {
  res.json({
    price: SUBSCRIPTION_PRICE,
    planExpiresAt: req.seller.planExpiresAt || null,
    live: isStoreLive(req.seller),
    trialDays: TRIAL_DAYS,
    ecocashNumber: OPERATOR_ECOCASH,
    operatorWhatsapp: OPERATOR_WHATSAPP,
  })
})

// Admin auth: every /api/admin/* route requires the x-admin-key header.
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_KEY
  const given = req.headers['x-admin-key']
  if (!expected || typeof given !== 'string' || !safeEqual(given, expected)) {
    console.warn('Rejected admin request from', req.ip, req.method, req.path)
    return res.status(401).json({ error: 'Unauthorized.' })
  }
  next()
}

// Compare in constant time so the key can't be guessed character by character.
function safeEqual(a, b) {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

// List all sellers with their plan status (for the admin screen).
app.get('/api/admin/sellers', adminLimiter, requireAdmin, (req, res) => {
  const list = sellers()
    .map((s) => ({
      email: s.email,
      businessName: s.businessName,
      slug: s.slug,
      category: s.category || 'Other',
      ecocashNumber: s.ecocashNumber || '',
      whatsapp: s.whatsapp || '',
      productCount: productsForSeller(s.id).length,
      planExpiresAt: s.planExpiresAt || null,
      live: isStoreLive(s),
      createdAt: s.createdAt,
    }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  res.json({ sellers: list })
})

// All orders across every shop (for the admin overview), newest first.
app.get('/api/admin/orders', adminLimiter, requireAdmin, (req, res) => {
  const shopName = Object.fromEntries(sellers().map((s) => [s.id, s.businessName]))
  const all = orders()
  const list = all.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 100).map((o) => ({
    reference: o.reference,
    shop: shopName[o.sellerId] || '—',
    customer: o.customer?.name || '',
    items: (o.items || []).map((i) => `${i.qty}× ${i.name}`).join(', '),
    total: o.total,
    status: o.status,
    createdAt: o.createdAt,
  }))
  const gmvAll = all.reduce((s, o) => s + (o.total || 0), 0)
  const gmvPaid = all.filter((o) => o.status === 'paid').reduce((s, o) => s + (o.total || 0), 0)
  res.json({ orders: list, count: all.length, gmvAll, gmvPaid })
})

// Operator activates/extends a seller after confirming their EcoCash payment.
app.post('/api/admin/extend', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  const months = Math.max(1, Math.min(12, parseInt(req.body?.months, 10) || 1))
  const from = Math.max(Date.now(), seller.planExpiresAt || 0)
  seller.planExpiresAt = from + months * 30 * DAY
  await save()
  res.json({ email: seller.email, planExpiresAt: seller.planExpiresAt, live: isStoreLive(seller) })
})

// Suspend a seller (hide their shop immediately) — moderation.
app.post('/api/admin/suspend', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  seller.planExpiresAt = Date.now() - 1000
  await save()
  res.json({ email: seller.email, live: isStoreLive(seller) })
})

// ════════════════════════ MARKETPLACE + PUBLIC STOREFRONTS ════════════════════════
// Browse all live stores.
app.get('/api/sellers', (req, res) => {
  // Group the products once instead of rescanning the whole list per seller —
  // this is the home screen, so every visitor pays for whatever it costs.
  const availableBySeller = new Map()
  for (const p of products()) {
    if (p.available === false) continue
    const forSeller = availableBySeller.get(p.sellerId)
    if (forSeller) forSeller.push(p)
    else availableBySeller.set(p.sellerId, [p])
  }
  const list = sellers()
    .filter((s) => isStoreLive(s) && availableBySeller.has(s.id))
    .map((s) => {
      const mine = availableBySeller.get(s.id)
      return {
        slug: s.slug, businessName: s.businessName, tagline: s.tagline, category: s.category || 'Other',
        location: s.location, lat: s.lat ?? null, lng: s.lng ?? null,
        productCount: mine.length,
        sample: mine.slice(0, 3).map((p) => p.emoji),
        cover: (mine.find((p) => p.image) || {}).image || null,
      }
    })
    .sort((a, b) => a.businessName.localeCompare(b.businessName))
  res.json({ sellers: list })
})

// A single store (business + available products).
app.get('/api/store/:slug', (req, res) => {
  const s = findSellerBySlug(req.params.slug)
  if (!s || !isStoreLive(s)) return res.status(404).json({ error: 'Store not found.' })
  res.json({
    business: {
      name: s.businessName, slug: s.slug, tagline: s.tagline, whatsapp: s.whatsapp,
      location: s.location, hours: s.hours, currency: s.currency, deliveryFee: s.deliveryFee,
      ecocashNumber: s.ecocashNumber || '', ecocashName: s.ecocashName || '',
      acceptsPayment: Boolean(s.ecocashNumber),
    },
    menu: productsForSeller(s.id).filter((p) => p.available !== false).map(publicProduct),
  })
})

// Place an order. Payment is manual: the buyer sends EcoCash to the seller's
// number and confirms on WhatsApp. We record the order (status "pending") and
// return the seller's EcoCash details + a WhatsApp handoff link.
app.post('/api/store/:slug/order', costlyLimiter, async (req, res) => {
  const s = findSellerBySlug(req.params.slug)
  if (!s || !isStoreLive(s)) return res.status(404).json({ error: 'Store not found.' })
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const items = Array.isArray(body.items) ? body.items : []
  const customer = body.customer && typeof body.customer === 'object' ? body.customer : {}
  if (items.length === 0) return res.status(400).json({ error: 'Your cart is empty.' })
  if (items.length > 100) return res.status(400).json({ error: 'Too many items in one order.' })

  // Whitelist + bound customer fields — never store arbitrary client-sent keys/lengths.
  const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const cust = {
    name: clean(customer.name, 80),
    phone: clean(customer.phone, 30),
    address: clean(customer.address, 200),
    note: clean(customer.note, 300),
  }
  if (!cust.name || !cust.phone) return res.status(400).json({ error: 'Please provide your name and phone number.' })

  const byId = Object.fromEntries(productsForSeller(s.id).map((p) => [p.id, p]))
  const lineItems = []
  for (const item of items) {
    if (!item || typeof item !== 'object') return res.status(400).json({ error: 'That order looks malformed. Please try again.' })
    const { id, qty } = item
    const p = byId[id]
    if (!p || p.available === false) return res.status(400).json({ error: 'An item is no longer available.' })
    lineItems.push({ id, name: p.name, price: p.price, qty: Math.max(1, Math.min(50, parseInt(qty, 10) || 1)) })
  }
  const subtotal = lineItems.reduce((sum, i) => sum + i.price * i.qty, 0)
  const total = +(subtotal + (Number(s.deliveryFee) || 0)).toFixed(2)
  const reference = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`

  const order = { id: newId(), sellerId: s.id, reference, items: lineItems, customer: cust, total, status: 'pending', createdAt: Date.now() }
  orders().push(order)
  await save()

  res.json({
    reference,
    total,
    ecocashNumber: s.ecocashNumber || '',
    ecocashName: s.ecocashName || '',
    whatsappUrl: buildWhatsappLink(s, order),
  })
})

// ════════════════════════ REPORTS (user-generated content) ════════════════════════
// Buyers can flag a shop or a listing. Play's UGC policy expects this, and it's
// the backstop for when AI moderation is off or lets something through.
const REPORT_REASONS = ['scam', 'offensive', 'illegal', 'not-as-described', 'other']

app.post('/api/report', costlyLimiter, async (req, res) => {
  const { slug, productId = '', reason = 'other', detail = '' } = req.body || {}
  const seller = findSellerBySlug(String(slug || ''))
  if (!seller) return res.status(404).json({ error: 'Shop not found.' })

  const report = {
    id: newId(),
    sellerId: seller.id,
    shop: seller.businessName,
    productId: String(productId).slice(0, 40),
    reason: REPORT_REASONS.includes(reason) ? reason : 'other',
    detail: String(detail).replace(/\s+/g, ' ').trim().slice(0, 500),
    status: 'open',
    createdAt: Date.now(),
  }
  reports().push(report)
  await save()
  console.warn(`Report filed against ${seller.slug}: ${report.reason}`)
  res.json({ received: true })
})

// Operator view of what's been reported.
app.get('/api/admin/reports', adminLimiter, requireAdmin, (req, res) => {
  const list = reports().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 200)
  res.json({ reports: list, openCount: reports().filter((r) => r.status === 'open').length })
})

// Dismiss a report once it's been dealt with (suspending the seller is separate).
app.post('/api/admin/reports/:id/resolve', adminLimiter, requireAdmin, async (req, res) => {
  const r = reports().find((x) => x.id === req.params.id)
  if (!r) return res.status(404).json({ error: 'Report not found.' })
  r.status = 'resolved'
  await save()
  res.json({ id: r.id, status: r.status })
})

// Remove a single listing without suspending the whole shop.
app.delete('/api/admin/products/:id', adminLimiter, requireAdmin, async (req, res) => {
  const i = products().findIndex((p) => p.id === req.params.id)
  if (i === -1) return res.status(404).json({ error: 'Product not found.' })
  const [removed] = products().splice(i, 1)
  await save()
  console.warn(`Admin removed listing "${removed.name}" (${removed.id})`)
  res.json({ removed: removed.id })
})

// API-only backend. The frontend is the React Native app in ./mobile.
app.get('/', (req, res) => res.json({ service: 'earnoncampus-api', status: 'ok' }))

// Operator admin screen (self-contained page; all actions require the admin key).
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')))

// ── Last line of defence ────────────────────────────────────────────────────
// Express 4 doesn't catch rejections from async handlers, and an uncaught one
// takes the whole process down (a ~40s outage while Render restarts). Anything
// that slips past a route's own validation lands here instead.
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too large — please keep it under 6 MB.' : 'That photo could not be uploaded.'
    return res.status(413).json({ error: msg })
  }
  console.error('Unhandled error:', req.method, req.path, err)
  if (res.headersSent) return
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
})

// A rejected promise outside a request (a background save, a pg pool hiccup)
// must be logged, never fatal — the marketplace stays up.
process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err))
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err))

app.listen(PORT, () => {
  console.log(`EarnOnCampus API listening on http://localhost:${PORT}`)
})
