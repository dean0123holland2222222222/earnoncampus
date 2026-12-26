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
  productsForSeller, ordersForSeller, isStoreLive, trialEndsAt, isVerified, hasShop,
} from './db.js'
import { hashPassword, verifyPassword, signToken, requireAuth, optionalAuth, publicSeller } from './auth.js'
import { moderateListing, suggestListing, aiEnabled, checkAi } from './ai.js'
import { mountChat, deleteConversationsFor, postOrderMessage } from './chat.js'
import { mountGoogle, googleEnabled } from './google.js'
import { CAMPUSES, DELIVERY, FEE_METHODS, ADDRESS_METHODS, cleanCampuses, cleanDelivery, deliveryLabel } from './campuses.js'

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

// Local debugging only (LOG_REQUESTS=1): one line per request, so you can see
// what a phone on the LAN is actually asking for (e.g. photos that won't show).
if (process.env.LOG_REQUESTS) {
  app.use((req, res, next) => {
    const t = Date.now()
    if (req.method !== 'GET') console.log(`${req.ip} ${req.method} ${req.originalUrl} … started (${req.headers['content-length'] || '?'} bytes)`)
    res.on('finish', () => console.log(`${req.ip} ${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - t} ms)`))
    res.on('close', () => { if (!res.writableFinished) console.log(`${req.ip} ${req.method} ${req.originalUrl} ✗ connection dropped after ${Date.now() - t} ms`) })
    next()
  })
  // Reports from the app's dev diagnostics (mobile/src/devlog.js).
  app.all('/dev/log', express.text({ type: '*/*', limit: '5mb' }), (req, res) => {
    const size = req.method === 'POST' ? ` [body ${Buffer.byteLength(req.body || '')} bytes]` : ''
    console.log(`[device] ${req.query.e || ''} ${req.query.d || ''}${size}`)
    res.status(204).end()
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

// ── ID documents (seller verification) ──────────────────────────────────────
// These are government and student ID cards, so they are handled quite
// differently from product photos: never a public URL, never served from a CDN
// path anyone could guess. In production they go to ImageKit as *private*
// files, readable only through a short-lived signed URL that the admin console
// requests. Locally they're written outside the folder express.static serves,
// and streamed back only to an authenticated operator.
const docsDir = path.join(__dirname, '..', 'data', 'verification')
fs.mkdirSync(docsDir, { recursive: true })

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB — ID photos can be large
  fileFilter: (req, file, cb) => cb(null, Boolean(ALLOWED_IMAGE_TYPES[file.mimetype])),
})

async function saveIdDocument(file, sellerId) {
  const ext = sniffExtension(file.buffer)
  if (!ext) throw Object.assign(new Error('Unsupported image format'), { status: 400 })
  const name = `${sellerId}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`

  if (IMAGEKIT_ENABLED) {
    const res = await imagekit.upload({
      file: file.buffer,
      fileName: name,
      folder: '/earnoncampus-verification',
      isPrivateFile: true, // no public URL at all
    })
    return { store: 'imagekit', fileId: res.fileId, filePath: res.filePath }
  }
  fs.writeFileSync(path.join(docsDir, name), file.buffer)
  return { store: 'local', fileName: name }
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
  // Chat is polled every few seconds while open, so it has per-account limits
  // of its own instead (server/chat.js).
  skip: (req) => req.path.startsWith('/api/me/conversations'),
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

// Launch offer: every shop is free to the end of this day, Zimbabwe time (or
// for TRIAL_DAYS, if that's longer). Set FREE_UNTIL=YYYY-MM-DD on the server to
// move it, or FREE_UNTIL=off to end it. It covers the plan only: the ID is
// still due after TRIAL_DAYS.
const LAUNCH_DEFAULT = '2027-03-15'
// JavaScript reads 2027-02-31 as 3 March, so check the day survives a round trip.
const realDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s
const FREE_UNTIL_SET = (process.env.FREE_UNTIL || '').trim()
if (FREE_UNTIL_SET && FREE_UNTIL_SET !== 'off' && !realDay(FREE_UNTIL_SET)) console.warn(`FREE_UNTIL=${FREE_UNTIL_SET} is not a real day (YYYY-MM-DD): using ${LAUNCH_DEFAULT}.`)
const FREE_UNTIL_DAY = realDay(FREE_UNTIL_SET) ? FREE_UNTIL_SET : LAUNCH_DEFAULT
const FREE_UNTIL = FREE_UNTIL_SET === 'off' ? 0 : Date.parse(`${FREE_UNTIL_DAY}T00:00:00+02:00`) + DAY // midnight at the end of that day
const launchOn = () => Date.now() < FREE_UNTIL
// When a shop opened now stops being free.
const freeEnd = (now = Date.now()) => Math.max(now + TRIAL_DAYS * DAY, launchOn() ? FREE_UNTIL : 0)
// The offer's day, but only while it beats the normal trial, so the app says
// "Free until 15 March" instead of "Free for 14 days".
const offerDay = () => (freeEnd() === FREE_UNTIL ? FREE_UNTIL_DAY : null)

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
  // Orders from before delivery methods existed always paid the shop's fee.
  const fee = order.deliveryFee ?? (Number(seller.deliveryFee) || 0)
  const msg =
    `*New order — ${seller.businessName}*\n\n` +
    `${lines.join('\n')}\n` +
    (fee ? `Delivery: $${Number(fee).toFixed(2)}\n` : '') +
    `*Total: $${order.total.toFixed(2)}*\n` +
    (order.buyerPaid
      ? `I've paid${seller.ecocashNumber ? ` by EcoCash to ${seller.ecocashNumber}` : ''}.${order.buyerPaid.code ? ` EcoCash code: ${order.buyerPaid.code}` : ''}\n`
      : seller.ecocashNumber ? `I'm paying via EcoCash to ${seller.ecocashNumber}.\n` : '') +
    `\nCustomer: ${order.customer.name}\nPhone: ${order.customer.phone}\n` +
    (order.fulfilment ? `How: ${deliveryLabel(order.fulfilment)}\n` : '') +
    (order.customer.address ? `Deliver to: ${order.customer.address}\n` : '') +
    (order.customer.note ? `Note: ${order.customer.note}\n` : '') +
    `\nRef: ${order.reference}`
  return `https://wa.me/${seller.whatsapp}?text=${encodeURIComponent(msg)}`
}

// Every free-text field a client can set is trimmed and capped: the whole
// dataset is one JSON document, so one 200 KB "description" slows every save.
const clip = (v, max) => String(v ?? '').trim().slice(0, max)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Product images must be http(s) URLs (our own upload endpoint returns these).
// Anything else — javascript:, data:, a file path — is dropped rather than
// stored and handed to every buyer's phone and browser.
function safeImageUrl(v) {
  const s = String(v ?? '').trim()
  return /^https?:\/\/[^\s]+$/i.test(s) && s.length <= 500 ? s : null
}

function publicProduct(p) {
  return {
    id: p.id, name: p.name, description: p.description, price: p.price, category: p.category, emoji: p.emoji,
    image: p.image || null, type: p.type === 'service' ? 'service' : 'product', available: p.available !== false,
    // Where it can be found and how the buyer gets it (empty on older listings).
    campuses: p.campuses || [], delivery: p.delivery || [],
    createdAt: p.createdAt || 0, // for the "New" tag on cards
  }
}

// Every listing must say where it can be found and how the buyer gets it.
const CAMPUS_REQUIRED = 'Choose the campus where buyers can get this (you can pick more than one).'
const deliveryRequired = (type) => (type === 'service'
  ? 'Choose how you provide this service: meet on campus, go to the buyer, or online.'
  : 'Choose how buyers get this: pick-up, delivery, or courier.')

// ════════════════════════ AUTH ════════════════════════
// One account for buying and selling, like Amazon: sign up with your name, then
// order (the app requires an account to check out, for order history) and/or
// open a shop later with POST /api/me/shop.

// Turn an account into a shop. The free trial starts now — not at sign-up — so
// someone who only ever bought things doesn't find their trial used up.
function startShop(account, businessName) {
  const now = Date.now()
  Object.assign(account, {
    slug: uniqueSlug(clip(businessName, 80)),
    businessName: clip(businessName, 80),
    tagline: '', whatsapp: '', location: '', hours: '', currency: 'USD', deliveryFee: 0, category: 'Other',
    lat: null, lng: null,
    ecocashNumber: '', ecocashName: '',
    planExpiresAt: freeEnd(now), // free: the launch offer, or the normal trial
    // Sellers may trade unverified for TRIAL_DAYS; after this they need an
    // approved ID for the shop to stay visible, launch offer or not.
    trialEndsAt: now + TRIAL_DAYS * DAY,
    verification: { status: 'none', idType: null, reason: null, submittedAt: null },
    shopCreatedAt: now,
  })
}

app.post('/api/auth/register', authLimiter, async (req, res) => {
  const { email, password, name, businessName } = req.body || {}
  // App versions before accounts were split send a business name instead of a
  // person's name: keep creating the shop at sign-up for them.
  if (!email || !password || !(clip(name, 80) || clip(businessName, 80))) return res.status(400).json({ error: 'Your name, email and password are required.' })
  // A mistyped email can never receive a reset code, so catch it now.
  if (!EMAIL_RE.test(String(email).trim())) return res.status(400).json({ error: 'That email address doesn’t look right. Please check it.' })
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' })
  if (findSellerByEmail(String(email).trim())) return res.status(409).json({ error: 'An account with that email already exists. Log in instead.' })

  const account = {
    id: newId(),
    email: clip(email, 120),
    passwordHash: await hashPassword(password),
    name: clip(name, 80),
    phone: '',
    slug: null,
    businessName: '',
    createdAt: Date.now(),
  }
  if (clip(businessName, 80)) startShop(account, businessName)
  sellers().push(account)
  await save()
  res.json({ token: signToken(account), seller: publicSeller(account) })
})

app.post('/api/me/shop', requireAuth, async (req, res) => {
  const s = req.seller
  if (hasShop(s)) return res.status(409).json({ error: 'You already have a shop.' })
  const businessName = clip(req.body?.businessName, 80)
  if (!businessName) return res.status(400).json({ error: 'Your shop needs a name.' })
  startShop(s, businessName)
  // Opening a shop in the app means agreeing to the EarnOnCampus rules; keep a
  // record of which version (mobile/src/rules.js RULES_VERSION). App versions
  // from before the rules don't send one.
  const rules = clip(req.body?.rules, 20)
  if (rules) s.rulesAccepted = { version: rules, at: Date.now() }
  await save()
  res.json({ seller: publicSeller(s), live: isStoreLive(s) })
})

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {}
  const seller = findSellerByEmail(email || '')
  // Made with Google and no password set yet.
  if (seller && !seller.passwordHash) {
    return res.status(401).json({ error: 'This account signs in with Google. Tap “Continue with Google”, or use “Forgot password?” to add a password.', google: true })
  }
  if (!seller || !(await verifyPassword(password || '', seller.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password.' })
  }
  res.json({ token: signToken(seller), seller: publicSeller(seller) })
})

// ── Password reset (6-digit code by email) ──────────────────────────────────
const RESET_CODE_TTL = 15 * 60 * 1000 // 15 minutes
// A 6-digit code is only safe if it can't be guessed through: after this many
// wrong tries the code is thrown away and a new one must be requested. (The IP
// limiter alone isn't enough — mobile carriers hand out many IPs.)
const MAX_RESET_ATTEMPTS = 5

async function issueResetCode(seller, ttl) {
  const code = String(crypto.randomInt(100000, 1000000)) // 6 digits
  seller.resetCodeHash = await hashPassword(code)
  seller.resetCodeExpires = Date.now() + ttl
  seller.resetAttempts = 0
  await save()
  return code
}

// Step 1: request a code. Always responds the same way so we don't reveal
// which emails have accounts.
app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim()
  const seller = findSellerByEmail(email)
  if (seller) {
    const code = await issueResetCode(seller, RESET_CODE_TTL)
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
    seller.resetAttempts = (seller.resetAttempts || 0) + 1
    if (seller.resetAttempts >= MAX_RESET_ATTEMPTS) {
      delete seller.resetCodeHash
      delete seller.resetCodeExpires
      delete seller.resetAttempts
      await save()
      return res.status(400).json({ error: 'Too many wrong codes. Please request a new one.' })
    }
    await save()
    return res.status(400).json({ error: 'Incorrect code. Please check and try again.' })
  }

  seller.passwordHash = await hashPassword(newPassword)
  delete seller.resetCodeHash
  delete seller.resetCodeExpires
  delete seller.resetAttempts
  // Sign out every other phone on this account (see signToken).
  seller.tokenVersion = (seller.tokenVersion || 0) + 1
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
  // The person: anyone can update these.
  if (b.name !== undefined && !clip(b.name, 80)) return res.status(400).json({ error: 'Please enter your name.' })
  if (b.name !== undefined) s.name = clip(b.name, 80)
  if (b.phone !== undefined) s.phone = clip(b.phone, 30)
  // The shop: only once there is one (otherwise a slug-less account would
  // half-become a shop through the back door).
  if (hasShop(s)) {
    if (b.businessName !== undefined && !clip(b.businessName, 80)) return res.status(400).json({ error: 'Your shop needs a name.' })
    const limits = { businessName: 80, tagline: 140, whatsapp: 30, location: 120, hours: 80, currency: 8, category: 40, ecocashNumber: 30, ecocashName: 80 }
    for (const [f, max] of Object.entries(limits)) if (b[f] !== undefined) s[f] = clip(b[f], max)
    if (b.whatsapp !== undefined) s.whatsapp = normalizeWhatsapp(b.whatsapp)
    if (b.deliveryFee !== undefined) s.deliveryFee = Math.max(0, Number(b.deliveryFee) || 0)
    if (b.lat !== undefined) s.lat = b.lat === null ? null : Number(b.lat)
    if (b.lng !== undefined) s.lng = b.lng === null ? null : Number(b.lng)
  }
  await save()
  res.json({ seller: publicSeller(s), live: isStoreLive(s) })
})

// Seller-only routes: an account without a shop gets a clear answer instead of
// half-working (adding products to a shop that doesn't exist).
function requireShop(req, res, next) {
  if (!hasShop(req.seller)) return res.status(403).json({ error: 'Open a shop first: You → Start selling.' })
  next()
}

// The buyer's order history: everything this account ordered in the app.
app.get('/api/me/purchases', requireAuth, (req, res) => {
  const list = orders()
    .filter((o) => o.buyerId === req.seller.id)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 200)
    .map((o) => {
      const shop = findSellerById(o.sellerId)
      const open = shop && hasShop(shop) && !o.shopDeleted
      return {
        id: o.id, reference: o.reference, createdAt: o.createdAt, status: o.status, buyerPaid: o.buyerPaid || null,
        total: o.total, fulfilment: o.fulfilment || null, items: (o.items || []).map((i) => ({ id: i.id, name: i.name, price: i.price, qty: i.qty })),
        shop: open
          ? { slug: shop.slug, name: shop.businessName, live: isStoreLive(shop), ecocashNumber: shop.ecocashNumber || '', ecocashName: shop.ecocashName || '' }
          : { slug: null, name: 'A shop that has closed', live: false, ecocashNumber: '', ecocashName: '' },
        whatsappUrl: open ? buildWhatsappLink(shop, o) : null,
      }
    })
  res.json({ orders: list })
})

// "I've paid": the buyer says the EcoCash transfer is done, with the code from
// the EcoCash SMS if they have it. This is only their word for it, so the order
// stays pending until the seller checks their own EcoCash and marks it paid.
app.post('/api/me/purchases/:id/paid', requireAuth, async (req, res) => {
  const o = orders().find((x) => x.id === req.params.id && x.buyerId === req.seller.id)
  if (!o) return res.status(404).json({ error: 'Order not found.' })
  const code = clip(req.body?.code, 40).replace(/\s+/g, ' ')
  const before = o.buyerPaid
  // Tapping again changes nothing; adding or correcting the code does.
  if (o.status !== 'paid' && (!before || (code && code !== before.code))) {
    const times = (before?.times || 0) + 1
    if (times > 5) return res.status(429).json({ error: 'You’ve changed this a few times already. Message the seller instead.' })
    o.buyerPaid = { at: Date.now(), code, times }
    const amount = `$${Number(o.total).toFixed(2)}`
    postOrderMessage(req.seller, o, before
      ? `EcoCash code for my ${amount} payment: ${code}` // not "I've paid" again: it's one payment
      : `✅ I’ve paid ${amount} for this order.${code ? `\nEcoCash code: ${code}` : ''}\nPlease check your EcoCash and confirm.`)
    await save()
  }
  const shop = findSellerById(o.sellerId)
  res.json({
    status: o.status,
    buyerPaid: o.buyerPaid || null,
    whatsappUrl: shop && hasShop(shop) && !o.shopDeleted ? buildWhatsappLink(shop, o) : null,
  })
})

// Buyer ↔ shop messages (the Inbox tab).
mountChat(app)
mountGoogle(app, { newId })

// ── Verification (seller submits an ID card) ─────────────────────────────────
const ID_TYPES = { student: 'Student ID card', national: 'National ID card' }
// Optional: where "there's an ID to review" notices go.
const OPERATOR_EMAIL = process.env.OPERATOR_EMAIL || ''

app.get('/api/me/verification', requireAuth, requireShop, (req, res) => {
  const v = req.seller.verification || {}
  res.json({
    status: v.status || 'none',
    idType: v.idType || null,
    reason: v.reason || null,
    submittedAt: v.submittedAt || null,
    trialEndsAt: trialEndsAt(req.seller),
    required: true,
    idTypes: ID_TYPES,
  })
})

// Submit (or re-submit, after a rejection) an ID document.
app.post('/api/me/verification', costlyLimiter, requireAuth, requireShop, docUpload.single('document'), async (req, res) => {
  const idType = String(req.body?.idType || '')
  if (!ID_TYPES[idType]) return res.status(400).json({ error: 'Choose whether this is a student ID or a national ID.' })
  if (!req.file) return res.status(400).json({ error: 'Attach a photo of your ID (JPG, PNG or WebP, under 8 MB).' })
  if (req.seller.verification?.status === 'verified') return res.status(409).json({ error: 'Your account is already verified.' })

  try {
    const stored = await saveIdDocument(req.file, req.seller.id)
    // Replace any previous submission so we never keep more than one document.
    await deleteIdDocument(req.seller.verification)
    req.seller.verification = {
      status: 'pending',
      idType,
      document: stored,
      submittedAt: Date.now(),
      reason: null,
    }
    await save()
    console.log(`Verification submitted by ${req.seller.slug} (${idType})`)
    // Tell the operator there's something to review; an unreviewed ID means a
    // shop that goes dark when its trial ends. Not awaited — never delays the seller.
    if (OPERATOR_EMAIL) {
      sendEmail({
        to: OPERATOR_EMAIL,
        subject: `ID to review: ${req.seller.businessName}`,
        text: `${req.seller.businessName} (${req.seller.email}) sent a ${ID_TYPES[idType]} for verification.\n\nReview it in the admin console: ${BASE_URL}/admin`,
      }).catch(() => {})
    }
    res.json({ status: 'pending' })
  } catch (err) {
    console.error('verification upload failed:', err.message)
    if (err.status === 400) return res.status(400).json({ error: 'That file is not a JPG, PNG or WebP photo.' })
    res.status(502).json({ error: 'Could not upload your ID. Please try again.' })
  }
})

// Used when a document is replaced or the account is deleted.
async function deleteIdDocument(verification) {
  const doc = verification?.document
  if (!doc) return
  try {
    if (doc.store === 'imagekit' && IMAGEKIT_ENABLED && doc.fileId) await imagekit.deleteFile(doc.fileId)
    if (doc.store === 'local' && doc.fileName) fs.rmSync(path.join(docsDir, doc.fileName), { force: true })
  } catch (err) {
    console.error('could not delete ID document:', err.message)
  }
}

// Product photos we host ourselves (ImageKit, or data/uploads locally), once no
// listing uses them any more. Photos on other sites are left alone. ImageKit
// only gives us the URL at upload time, so the file is found by its name and
// checked against the URL's path before it's deleted. Returns how many went.
async function deleteProductPhotos(urls) {
  const inUse = new Set(products().map((p) => p.image).filter(Boolean))
  const endpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').replace(/\/+$/, '')
  let deleted = 0
  for (const url of new Set(urls.filter(Boolean))) {
    if (inUse.has(url)) continue
    try {
      const { pathname } = new URL(url)
      const name = path.posix.basename(decodeURIComponent(pathname))
      if (!/^[\w.-]+$/.test(name)) continue
      if (IMAGEKIT_ENABLED && endpoint && url.startsWith(endpoint + '/')) {
        const files = await imagekit.listFiles({ path: '/earnoncampus', name })
        for (const f of files) {
          if (f.type === 'file' && f.fileId && decodeURIComponent(pathname).endsWith(f.filePath)) {
            await imagekit.deleteFile(f.fileId)
            deleted++
          }
        }
      } else if (pathname === `/uploads/${name}`) {
        const file = path.join(uploadsDir, name)
        if (fs.existsSync(file)) { fs.rmSync(file); deleted++ }
      }
    } catch (err) {
      console.error('could not delete a product photo:', err.message)
    }
  }
  return deleted
}

// Delete an account and everything personal in it: the shop, its listings and
// their photos, the ID document and the account's chats. Orders are kept but
// stripped of personal details: the buyer's own order history and the
// platform's sales totals shouldn't vanish with the shop. Used by "Delete my
// account" in the app, and by the admin console (requests made by email, and
// test accounts).
async function deleteAccount(s) {
  // The ID document goes with the account — it must not outlive it.
  await deleteIdDocument(s.verification)

  const myProducts = products().filter((p) => p.sellerId === s.id)
  for (const p of myProducts) products().splice(products().indexOf(p), 1)

  for (const o of orders()) {
    if (o.sellerId === s.id) {
      o.customer = { name: 'Removed', phone: '', address: '', note: '' }
      o.shopDeleted = true
    }
    // Orders this account placed as a buyer: the seller keeps the sale, but
    // not who it was.
    if (o.buyerId === s.id) {
      o.customer = { name: 'Removed', phone: '', address: '', note: '' }
      if (o.buyerPaid) o.buyerPaid = { at: o.buyerPaid.at, code: '' }
      delete o.buyerId
    }
  }

  // Their conversations go too, for both sides: a chat can't outlive one of
  // the two people in it.
  const chats = deleteConversationsFor(s.id)

  // Look the account up again: the awaits above let a second delete of the same
  // account (a double tap) get here first, and splice(-1) would remove the last account.
  const at = sellers().indexOf(s)
  if (at !== -1) sellers().splice(at, 1)
  await save()
  // Photos after the save: a photo that won't delete mustn't leave the account half-deleted.
  const photos = await deleteProductPhotos(myProducts.map((p) => p.image))
  return { products: myProducts.length, chats, photos }
}

// Google Play requires an in-app way to delete your account, and it must
// actually erase the data.
app.delete('/api/me', requireAuth, async (req, res) => {
  const s = req.seller
  const { password, confirm } = req.body || {}
  if (!s.passwordHash) {
    // Accounts made with Google have no password: they type their email instead.
    if (String(confirm || '').trim().toLowerCase() !== String(s.email).toLowerCase()) {
      return res.status(401).json({ error: 'Type your email address exactly to delete your account.' })
    }
  } else if (!password || !(await verifyPassword(password, s.passwordHash))) {
    return res.status(401).json({ error: 'Please enter your current password to delete your account.' })
  }
  const r = await deleteAccount(s)
  console.log(`Account deleted: ${s.slug || '(buyer account)'} (${r.products} products, ${r.photos} photos, ${r.chats} conversations removed)`)
  res.json({ deleted: true })
})

app.get('/api/me/products', requireAuth, requireShop, (req, res) => {
  res.json({ products: productsForSeller(req.seller.id) })
})

app.post('/api/me/products', requireAuth, requireShop, async (req, res) => {
  const { name, description = '', price, category = 'General', emoji = '🛍️', image = '', type = 'product' } = req.body || {}
  if (!clip(name, 120) || price === undefined || price === '') return res.status(400).json({ error: 'Name and price are required.' })
  const kind = type === 'service' ? 'service' : 'product'
  const campuses = cleanCampuses(req.body.campuses)
  if (!campuses.length) return res.status(400).json({ error: CAMPUS_REQUIRED })
  const delivery = cleanDelivery(req.body.delivery, kind)
  if (!delivery.length) return res.status(400).json({ error: deliveryRequired(kind) })

  const mod = await moderateListing({ name, description, category })
  if (!mod.allowed) {
    return res.status(400).json({ error: `This listing can't be published — it may break EarnOnCampus rules${mod.reason ? ` (${mod.reason})` : ''}. If this is a mistake, edit the wording.` })
  }

  const product = {
    id: newId(), sellerId: req.seller.id,
    name: clip(name, 120), description: clip(description, 1000),
    price: Math.max(0, Number(price) || 0), category: clip(category, 40) || 'General',
    emoji: clip(emoji, 16) || '🛍️', image: safeImageUrl(image),
    type: kind, campuses, delivery,
    available: true, createdAt: Date.now(),
  }
  products().push(product)
  await save()
  res.json({ product })
})

// Upload a product photo; returns a public URL to store on a product.
app.post('/api/upload', costlyLimiter, requireAuth, requireShop, upload.single('photo'), async (req, res) => {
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

app.put('/api/me/products/:id', requireAuth, requireShop, async (req, res) => {
  const p = products().find((x) => x.id === req.params.id && x.sellerId === req.seller.id)
  if (!p) return res.status(404).json({ error: 'Product not found.' })
  const b = req.body || {}

  // Where and how: if sent, they can't be emptied. (Older app versions don't
  // send them, and keep what's stored.) Switching between product and service
  // keeps only the delivery options that still make sense.
  const kind = b.type !== undefined ? (b.type === 'service' ? 'service' : 'product') : (p.type === 'service' ? 'service' : 'product')
  const campuses = b.campuses !== undefined ? cleanCampuses(b.campuses) : null
  if (campuses && !campuses.length) return res.status(400).json({ error: CAMPUS_REQUIRED })
  const delivery = b.delivery !== undefined || b.type !== undefined ? cleanDelivery(b.delivery !== undefined ? b.delivery : p.delivery, kind) : null
  if (b.delivery !== undefined && !delivery.length) return res.status(400).json({ error: deliveryRequired(kind) })

  // Moderate the merged text fields before mutating the stored product, but
  // only if the text actually changed: the app sends every field on each save,
  // and text that was already checked needn't use up another AI request.
  const text = {
    name: b.name !== undefined ? clip(b.name, 120) : p.name, // as it will be stored
    description: b.description !== undefined ? clip(b.description, 1000) : p.description,
    category: b.category !== undefined ? clip(b.category, 40) || 'General' : p.category,
  }
  if (text.name !== p.name || text.description !== p.description || text.category !== p.category) {
    const mod = await moderateListing(text)
    if (!mod.allowed) {
      return res.status(400).json({ error: `This listing can't be published — it may break EarnOnCampus rules${mod.reason ? ` (${mod.reason})` : ''}. If this is a mistake, edit the wording.` })
    }
  }

  if (b.name !== undefined && !clip(b.name, 120)) return res.status(400).json({ error: 'Name is required.' })
  if (b.name !== undefined) p.name = clip(b.name, 120)
  if (b.description !== undefined) p.description = clip(b.description, 1000)
  if (b.price !== undefined) p.price = Math.max(0, Number(b.price) || 0)
  if (b.category !== undefined) p.category = clip(b.category, 40) || 'General'
  if (b.emoji !== undefined) p.emoji = clip(b.emoji, 16) || '🛍️'
  if (b.image !== undefined) p.image = safeImageUrl(b.image)
  if (b.type !== undefined) p.type = kind
  if (campuses) p.campuses = campuses
  if (delivery) p.delivery = delivery
  if (b.available !== undefined) p.available = Boolean(b.available)
  await save()
  res.json({ product: p })
})

// AI: draft a description + category from a product name. `problem` says why
// there's no suggestion (off, key, credit, busy, unreachable, empty…).
app.post('/api/me/assist', costlyLimiter, requireAuth, requireShop, async (req, res) => {
  const name = String(req.body?.name || '').trim()
  if (!name) return res.status(400).json({ error: 'Enter a name first.' })
  const categories = Array.isArray(req.body?.categories) && req.body.categories.length ? req.body.categories : DEFAULT_CATEGORIES
  const { suggestion, problem } = await suggestListing({ name, categories })
  res.json({ suggestion, enabled: aiEnabled(), problem })
})

// Admin: is the AI helper working? Makes one tiny real call.
app.post('/api/admin/ai-check', adminLimiter, requireAdmin, async (req, res) => {
  res.json(await checkAi())
})

app.delete('/api/me/products/:id', requireAuth, requireShop, async (req, res) => {
  const idx = products().findIndex((x) => x.id === req.params.id && x.sellerId === req.seller.id)
  if (idx === -1) return res.status(404).json({ error: 'Product not found.' })
  products().splice(idx, 1)
  await save()
  res.json({ ok: true })
})

app.get('/api/me/orders', requireAuth, requireShop, (req, res) => {
  res.json({ orders: ordersForSeller(req.seller.id) })
})

// Seller manually marks an order paid/pending (payments happen via EcoCash off-app).
app.patch('/api/me/orders/:id', requireAuth, requireShop, async (req, res) => {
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

// Public, no login: what the app needs before anyone has an account — e.g. the
// "No email? Message us on WhatsApp" link on the password-reset screen.
// Campuses for the pickers and labels, and the delivery options' names.
app.get('/api/campuses', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600')
  res.json({ campuses: CAMPUSES, delivery: DELIVERY, feeMethods: FEE_METHODS, addressMethods: ADDRESS_METHODS })
})

app.get('/api/info', (req, res) => {
  // trialDays is how long a shop opened today stays free: app versions before
  // the launch offer show "Free for <trialDays> days", so it must count the offer.
  res.json({
    operatorWhatsapp: OPERATOR_WHATSAPP, subscriptionPrice: SUBSCRIPTION_PRICE,
    trialDays: Math.max(TRIAL_DAYS, Math.floor((freeEnd() - Date.now()) / DAY)),
    freeUntil: offerDay(), // 'YYYY-MM-DD' while the launch offer runs, else null
    aiHelper: aiEnabled(),
    googleSignIn: googleEnabled, // the app shows "Continue with Google" only when this is true
  })
})

app.get('/api/me/subscription', requireAuth, requireShop, (req, res) => {
  res.json({
    price: SUBSCRIPTION_PRICE,
    planExpiresAt: req.seller.planExpiresAt || null,
    live: isStoreLive(req.seller),
    // Suspended by the operator: paying again must not look like the fix.
    suspended: Boolean(req.seller.suspended),
    // True once the trial is over without an approved ID: the shop stays hidden
    // even with a paid plan, and the app must say so instead of "Active".
    needsVerification: !isVerified(req.seller) && Date.now() >= trialEndsAt(req.seller),
    trialDays: TRIAL_DAYS,
    // Set while this shop is free under the launch offer (its plan ends with it).
    freeUntil: launchOn() && req.seller.planExpiresAt === FREE_UNTIL ? FREE_UNTIL_DAY : null,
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

// One word for "why is this shop (not) visible", so the operator never has to
// work it out from three dates. Order matters: the first match wins.
function sellerStatus(s) {
  const now = Date.now()
  if (s.suspended) return 'suspended'
  if (!s.planExpiresAt || s.planExpiresAt <= now) return 'expired'
  if (!isVerified(s) && now >= trialEndsAt(s)) return 'needs-id'
  return (s.payments || []).some((p) => p.amount > 0) ? 'paid' : 'trial'
}

// List all sellers with their plan status (for the admin screen).
app.get('/api/admin/sellers', adminLimiter, requireAdmin, (req, res) => {
  const now = Date.now()
  const list = sellers()
    .filter((s) => hasShop(s)) // buyer-only accounts aren't sellers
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
      status: sellerStatus(s),
      suspended: Boolean(s.suspended),
      verification: s.verification?.status || 'none',
      paidTotal: (s.payments || []).reduce((sum, p) => sum + (p.amount || 0), 0),
      createdAt: s.createdAt,
    }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  // Money actually recorded through "Paid +N months", not live shops × price:
  // shops on their free trial are live but have paid nothing.
  const since = now - 30 * DAY
  const collected30d = sellers().reduce((sum, s) =>
    sum + (s.payments || []).filter((p) => p.at >= since).reduce((a, p) => a + (p.amount || 0), 0), 0)
  const buyerAccounts = sellers().filter((s) => !hasShop(s)).length
  res.json({ sellers: list, collected30d, price: SUBSCRIPTION_PRICE, buyerAccounts })
})

// Every account, buyers included: for clearing out test accounts, and for
// acting on a deletion request sent by email (the delete-account page offers one).
app.get('/api/admin/accounts', adminLimiter, requireAdmin, (req, res) => {
  const list = sellers().map((s) => ({
    id: s.id,
    email: s.email,
    name: s.name || '',
    businessName: hasShop(s) ? s.businessName : '',
    hasShop: hasShop(s),
    productCount: products().filter((p) => p.sellerId === s.id).length,
    ordersReceived: orders().filter((o) => o.sellerId === s.id).length,
    ordersPlaced: orders().filter((o) => o.buyerId === s.id).length,
    createdAt: s.createdAt || null,
  })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  res.json({ accounts: list })
})

// Delete one account for good, exactly as "Delete my account" does. The admin
// has to type the account's email, so a slip can't do it. By id, because
// older data can hold two accounts on one email.
app.post('/api/admin/accounts/:id/delete', adminLimiter, requireAdmin, async (req, res) => {
  const s = sellers().find((x) => x.id === req.params.id)
  if (!s) return res.status(404).json({ error: 'Account not found. It may already be deleted.' })
  const typed = String(req.body?.confirm || '').trim().toLowerCase()
  if (!typed || typed !== String(s.email || '').trim().toLowerCase()) {
    return res.status(400).json({ error: 'Type the account’s email exactly to delete it.' })
  }
  const r = await deleteAccount(s)
  console.log(`Account deleted by admin: ${s.slug || '(buyer account)'} (${r.products} products, ${r.photos} photos, ${r.chats} conversations removed)`)
  res.json({ deleted: true, ...r })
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
// `paid: false` is for free months (e.g. the first friends you onboard): the
// plan is extended but nothing is recorded as income.
app.post('/api/admin/extend', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  const months = Math.max(1, Math.min(12, parseInt(req.body?.months, 10) || 1))
  const paid = req.body?.paid !== false
  const from = Math.max(Date.now(), seller.planExpiresAt || 0)
  seller.planExpiresAt = from + months * 30 * DAY
  ;(seller.payments ||= []).push({ at: Date.now(), months, amount: paid ? months * SUBSCRIPTION_PRICE : 0 })
  await save()
  res.json({ email: seller.email, planExpiresAt: seller.planExpiresAt, live: isStoreLive(seller) })
})

// Suspend a seller (hide their shop immediately) — moderation. A flag rather
// than an expired plan: an expired plan tells the seller to pay, and a later
// "+1 month" would quietly bring a suspended shop back.
app.post('/api/admin/suspend', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  seller.suspended = true
  await save()
  console.warn(`Account suspended: ${seller.slug || '(buyer account)'}`)
  res.json({ email: seller.email, live: isStoreLive(seller) })
})

app.post('/api/admin/unsuspend', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  delete seller.suspended
  await save()
  res.json({ email: seller.email, live: isStoreLive(seller) })
})

// Password help that doesn't depend on email. Until a sending domain is
// verified, Resend only delivers to the account owner, so a seller locked out
// would have no way back in. The operator makes a code here and sends it on
// WhatsApp; the seller types it into the app's "Enter your code" screen.
const OPERATOR_RESET_TTL = 60 * 60 * 1000 // 1 hour — WhatsApp replies aren't instant
app.post('/api/admin/reset-code', adminLimiter, requireAdmin, async (req, res) => {
  const seller = findSellerByEmail(req.body?.email || '')
  if (!seller) return res.status(404).json({ error: 'Seller not found.' })
  const code = await issueResetCode(seller, OPERATOR_RESET_TTL)
  console.log(`Operator issued a reset code for ${seller.slug}`)
  res.json({ email: seller.email, code, expiresInMinutes: OPERATOR_RESET_TTL / 60000 })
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
        verified: isVerified(s),
        // Item names, so the app's search finds "noodles" or "printing" and not
        // only shop names. Capped to keep the home-screen payload small.
        items: mine.slice(0, 40).map((p) => String(p.name || '').slice(0, 60)),
        sample: mine.slice(0, 3).map((p) => p.emoji),
        cover: (mine.find((p) => p.image) || {}).image || null,
        campuses: [...new Set(mine.flatMap((p) => p.campuses || []))].slice(0, 10),
      }
    })
    .sort((a, b) => a.businessName.localeCompare(b.businessName))
  res.json({ sellers: list })
})

// ── Products across all shops ───────────────────────────────────────────────
// The marketplace home is a product grid, Amazon-style: search "noodles" and
// see every seller's noodles, not a list of shop names to open one by one.
function shopSummary(s) {
  return {
    slug: s.slug, name: s.businessName, verified: isVerified(s), category: s.category || 'Other',
    location: s.location || '', hours: s.hours || '', whatsapp: s.whatsapp || '',
    deliveryFee: Number(s.deliveryFee) || 0, lat: s.lat ?? null, lng: s.lng ?? null,
  }
}

// How many of each product have been ordered — real social proof ("12 ordered")
// in place of star ratings, which we don't have and won't fake.
function orderedCounts() {
  const counts = new Map()
  for (const o of orders()) for (const i of o.items || []) counts.set(i.id, (counts.get(i.id) || 0) + (Number(i.qty) || 1))
  return counts
}

app.get('/api/products', (req, res) => {
  const live = new Map(sellers().filter((s) => isStoreLive(s)).map((s) => [s.id, s]))
  const counts = orderedCounts()
  const list = []
  for (const p of products()) {
    const s = live.get(p.sellerId)
    if (!s || p.available === false) continue
    list.push({ ...publicProduct(p), ordered: counts.get(p.id) || 0, shop: shopSummary(s) })
  }
  // Photos first (a wall of emoji tiles looks empty), then newest.
  list.sort((a, b) => (Number(Boolean(b.image)) - Number(Boolean(a.image))) || (b.createdAt - a.createdAt))
  res.json({ products: list.slice(0, 500) })
})

app.get('/api/products/:id', (req, res) => {
  const p = products().find((x) => x.id === req.params.id)
  const s = p ? findSellerById(p.sellerId) : null
  if (!p || p.available === false || !isStoreLive(s)) return res.status(404).json({ error: 'This item isn’t available right now.' })
  const counts = orderedCounts()
  res.json({
    product: { ...publicProduct(p), ordered: counts.get(p.id) || 0 },
    shop: { ...shopSummary(s), tagline: s.tagline || '', acceptsPayment: Boolean(s.ecocashNumber) },
    more: productsForSeller(s.id).filter((x) => x.id !== p.id && x.available !== false).slice(0, 10)
      .map((x) => ({ ...publicProduct(x), ordered: counts.get(x.id) || 0 })),
  })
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
      verified: isVerified(s),
    },
    menu: (() => {
      const counts = orderedCounts()
      return productsForSeller(s.id).filter((p) => p.available !== false).map((p) => ({ ...publicProduct(p), ordered: counts.get(p.id) || 0 }))
    })(),
  })
})

// Place an order. Payment is manual: the buyer sends EcoCash to the seller's
// number and confirms on WhatsApp. We record the order (status "pending") and
// return the seller's EcoCash details + a WhatsApp handoff link.
// Web shop links stay guest checkout; the app sends the buyer's token so the
// order lands in their history (GET /api/me/purchases).
app.post('/api/store/:slug/order', costlyLimiter, optionalAuth, async (req, res) => {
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
  // How the buyer gets it: one of the ways these items are offered. Apps from
  // before this existed don't send it, and pay the shop's fee as they always did.
  const offered = new Set(items.flatMap((item) => byId[item.id]?.delivery || []))
  let fulfilment = null
  if (body.fulfilment !== undefined && body.fulfilment !== null && body.fulfilment !== '') {
    const f = String(body.fulfilment)
    if (!Object.hasOwn(DELIVERY.product, f) || (offered.size && !offered.has(f))) {
      return res.status(400).json({ error: 'Choose how you want to get your order.' })
    }
    fulfilment = f
  }
  if (fulfilment && ADDRESS_METHODS.includes(fulfilment) && !cust.address) {
    return res.status(400).json({ error: 'Tell the seller where to deliver.' })
  }
  const shopFee = Number(s.deliveryFee) || 0
  const deliveryFee = fulfilment ? (FEE_METHODS.includes(fulfilment) ? shopFee : 0) : shopFee
  const subtotal = lineItems.reduce((sum, i) => sum + i.price * i.qty, 0)
  const total = +(subtotal + deliveryFee).toFixed(2)
  const reference = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`

  const order = { id: newId(), sellerId: s.id, reference, items: lineItems, customer: cust, fulfilment, deliveryFee, total, status: 'pending', createdAt: Date.now() }
  const buyer = req.seller
  if (buyer) {
    order.buyerId = buyer.id
    // Remember what they typed so the next checkout is already filled in.
    if (!buyer.name) buyer.name = cust.name
    buyer.phone = cust.phone
  }
  orders().push(order)
  await save()

  res.json({
    id: buyer ? order.id : undefined, // lets the app come back to "I've paid"
    reference,
    total,
    fulfilment,
    deliveryFee,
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

// ── Verification review (operator) ──────────────────────────────────────────
app.get('/api/admin/verifications', adminLimiter, requireAdmin, (req, res) => {
  const list = sellers()
    .filter((s) => s.verification?.status && s.verification.status !== 'none')
    .map((s) => ({
      id: s.id,
      email: s.email,
      businessName: s.businessName,
      slug: s.slug,
      idType: s.verification.idType,
      idTypeLabel: ID_TYPES[s.verification.idType] || s.verification.idType,
      status: s.verification.status,
      reason: s.verification.reason || null,
      submittedAt: s.verification.submittedAt || null,
      trialEndsAt: trialEndsAt(s),
      live: isStoreLive(s),
    }))
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0))
  res.json({ verifications: list, pendingCount: list.filter((v) => v.status === 'pending').length })
})

// Hand the operator a short-lived view of one ID document. Nothing here is
// cacheable or shareable for long, and the file is never public.
app.get('/api/admin/verifications/:id/document', adminLimiter, requireAdmin, (req, res) => {
  const s = findSellerById(req.params.id)
  const doc = s?.verification?.document
  if (!doc) return res.status(404).json({ error: 'No document on file.' })

  if (doc.store === 'imagekit') {
    if (!IMAGEKIT_ENABLED) return res.status(503).json({ error: 'Image storage is not configured.' })
    const url = imagekit.url({ path: doc.filePath, signed: true, expireSeconds: 300 })
    return res.json({ url, expiresIn: 300 })
  }
  const file = path.join(docsDir, String(doc.fileName || ''))
  if (!file.startsWith(docsDir) || !fs.existsSync(file)) return res.status(404).json({ error: 'Document file is missing.' })
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(file)
})

app.post('/api/admin/verifications/:id/decide', adminLimiter, requireAdmin, async (req, res) => {
  const s = findSellerById(req.params.id)
  // Only a seller who actually sent a document can be approved or rejected.
  if (!s?.verification?.document || s.verification.status === 'none') return res.status(404).json({ error: 'No submission found.' })
  const approve = Boolean(req.body?.approve)
  const reason = String(req.body?.reason || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!approve && !reason) return res.status(400).json({ error: 'Give a reason so the seller knows what to fix.' })

  s.verification.status = approve ? 'verified' : 'rejected'
  s.verification.reason = approve ? null : reason
  s.verification.decidedAt = Date.now()
  await save()
  console.log(`Verification ${s.verification.status} for ${s.slug}`)
  // Let the seller know — otherwise they only find out by opening Settings.
  sendEmail({
    to: s.email,
    subject: approve ? 'Your EarnOnCampus shop is verified' : 'Your EarnOnCampus ID was not accepted',
    text: approve
      ? `Good news — the ID you sent for ${s.businessName} has been approved. Your shop now shows as Verified to buyers.`
      : `We couldn't accept the ID you sent for ${s.businessName}.\n\nReason: ${reason}\n\nOpen the app, go to Sell → Settings → Verification, and upload a new photo.`,
  }).catch(() => {})
  res.json({ id: s.id, status: s.verification.status, live: isStoreLive(s) })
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

// Health check (uptime monitors can ping this, or `/`, to keep the free instance awake).
app.get('/health', (req, res) => res.json({ service: 'earnoncampus-api', status: 'ok' }))

// ════════════════════════ WEB STOREFRONT ════════════════════════
// Buyers mostly arrive from a WhatsApp group or status, and asking them to
// install an app to buy one plate of food loses most of them. So every shop
// also has a plain web page — /s/<slug> — that works in any phone browser:
// browse, order, pay by EcoCash, hand off to WhatsApp. /shops lists them all.
// The app remains the seller's tool; this is the buyer's front door.
const webDir = path.join(__dirname, 'web')
const marketTemplate = fs.readFileSync(path.join(webDir, 'market.html'), 'utf8')
// Optional: where "Want to sell? Get the app" points. Left out until set, so
// the page never links to a store listing that doesn't exist yet.
const APP_DOWNLOAD_URL = process.env.APP_DOWNLOAD_URL || ''

// The web shop searches with the app's own search code, so both find the same
// things (typos, Shona and Ndebele words, "under $3").
const searchScript = path.join(__dirname, '..', 'mobile', 'src', 'search.js')
app.get('/web/search.js', (req, res) => res.sendFile(searchScript, { maxAge: '1h' }))
app.use('/web', express.static(webDir, { index: false, maxAge: '1h' }))
// Privacy policy + account deletion, served from the same deploy so the app's
// links work without a separate GitHub Pages step.
app.use('/legal', express.static(path.join(__dirname, '..', 'docs'), { maxAge: '1h' }))

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Seller-written text goes into the page only through escHtml (meta tags) or
// textContent (market.js), and the CSP forbids inline script, so a shop name
// can't become a script.
const WEB_CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' https: data:",
  "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

function sendMarketPage(res, { title, description, image, path: pagePath, status = 200 }) {
  // WhatsApp builds the link preview from these tags: a shop link with its
  // name and a photo gets tapped far more than a bare URL.
  const og = [
    `<meta property="og:title" content="${escHtml(title)}">`,
    `<meta property="og:description" content="${escHtml(description)}">`,
    `<meta property="og:url" content="${escHtml(BASE_URL + pagePath)}">`,
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="EarnOnCampus">',
    image ? `<meta property="og:image" content="${escHtml(image)}">` : '',
  ].filter(Boolean).join('\n')
  const html = marketTemplate
    .replace('{{TITLE}}', escHtml(title))
    .replace('{{DESCRIPTION}}', escHtml(description))
    .replace('{{OG}}', og)
    .replace('{{APP_URL}}', escHtml(APP_DOWNLOAD_URL))
  res.status(status).set({
    'Content-Security-Policy': WEB_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-cache',
  }).type('html').send(html)
}

// The home page: every item from every open shop. Served at / too, so the bare
// domain someone types (or a keep-alive monitor pings) shows the marketplace.
const homePage = (req, res) => sendMarketPage(res, {
  title: 'EarnOnCampus — buy and sell on campus',
  description: 'Food, thrift, printing, tutoring and more from students and local sellers on campus. Order online, pay with EcoCash.',
  path: '/shops',
})
app.get('/', homePage)
app.get('/shops', homePage)

app.get('/cart', (req, res) => sendMarketPage(res, {
  title: 'Your cart — EarnOnCampus',
  description: 'Your EarnOnCampus cart.',
  path: '/cart',
}))

// One product, with its own link preview — a seller can share a single item.
app.get('/p/:id', (req, res) => {
  const p = products().find((x) => x.id === req.params.id)
  const s = p ? findSellerById(p.sellerId) : null
  if (!p || p.available === false || !isStoreLive(s)) {
    return sendMarketPage(res, {
      title: 'Item not available — EarnOnCampus',
      description: 'This item isn’t available right now. See what else is on sale on campus.',
      path: `/p/${encodeURIComponent(req.params.id)}`,
      status: 404,
    })
  }
  const priceText = `${p.type === 'service' ? 'from ' : ''}$${Number(p.price).toFixed(2)}`
  sendMarketPage(res, {
    title: `${p.name} — ${priceText} · ${s.businessName}`,
    description: p.description || `Sold by ${s.businessName} on EarnOnCampus. Order online, pay with EcoCash.`,
    image: safeImageUrl(p.image),
    path: `/p/${p.id}`,
  })
})

app.get('/s/:slug', (req, res) => {
  const s = findSellerBySlug(req.params.slug)
  if (!s || !isStoreLive(s)) {
    return sendMarketPage(res, {
      title: 'Shop not found — EarnOnCampus',
      description: 'This shop isn’t open right now. See the other shops on campus.',
      path: `/s/${encodeURIComponent(req.params.slug)}`,
      status: 404,
    })
  }
  const cover = productsForSeller(s.id).find((p) => p.available !== false && safeImageUrl(p.image))
  sendMarketPage(res, {
    title: `${s.businessName} — order on EarnOnCampus`,
    description: s.tagline || `Order from ${s.businessName} on campus and pay with EcoCash.`,
    image: cover ? cover.image : null,
    path: `/s/${s.slug}`,
  })
})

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

// Accounts created before ID verification existed have no trialEndsAt, so they
// would fall back to signup + 14 days — already in the past — and vanish from
// the marketplace the moment this version deploys. Give each of them a fresh
// 14 days from first boot to get verified. Runs once: the field is then set.
{
  const legacy = sellers().filter((s) => hasShop(s) && !s.trialEndsAt)
  if (legacy.length) {
    const graceEnds = Date.now() + TRIAL_DAYS * DAY
    for (const s of legacy) s.trialEndsAt = Math.max(graceEnds, (s.createdAt || 0) + TRIAL_DAYS * DAY)
    await save()
    console.log(`Verification grace period set for ${legacy.length} existing seller(s).`)
  }
}

// Shops opened before the launch offer get it too: every live plan that would
// end sooner now runs to FREE_UNTIL. Lapsed and suspended shops are left alone,
// so old test shops don't reappear. Once per offer date, marked on the seller.
if (launchOn()) {
  const now = Date.now()
  const owed = sellers().filter((s) => hasShop(s) && !s.suspended && s.launchOffer !== FREE_UNTIL_DAY
    && s.planExpiresAt > now && s.planExpiresAt < FREE_UNTIL)
  if (owed.length) {
    for (const s of owed) { s.planExpiresAt = FREE_UNTIL; s.launchOffer = FREE_UNTIL_DAY }
    await save()
    console.log(`Launch offer: ${owed.length} shop(s) now free until ${FREE_UNTIL_DAY}.`)
  }
}

app.listen(PORT, () => {
  console.log(`EarnOnCampus API listening on http://localhost:${PORT}`)
})
