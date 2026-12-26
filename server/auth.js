import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { findSellerById } from './db.js'

const DEV_FALLBACK_SECRET = 'dev-secret-change-me-in-production'
const JWT_SECRET = process.env.JWT_SECRET || DEV_FALLBACK_SECRET
const TOKEN_TTL = '30d'

// Fail fast in production rather than running with a guessable signing key.
// (A known secret means anyone can forge a valid login token.)
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || JWT_SECRET === DEV_FALLBACK_SECRET)) {
  throw new Error(
    'JWT_SECRET is not set (or is still the dev default). Set a strong, unique JWT_SECRET ' +
    'environment variable before running in production.'
  )
}

export async function hashPassword(plain) {
  return bcrypt.hash(plain, 10)
}

// False, rather than a crash, for an account with no password (made with Google).
export async function verifyPassword(plain, hash) {
  if (!hash || typeof plain !== 'string') return false
  return bcrypt.compare(plain, hash)
}

// `v` is the seller's token version. Bumping it (on a password reset) signs out
// every phone still holding an older token — otherwise someone who got into an
// account would keep their session for 30 days after the owner reset it.
export function signToken(seller) {
  return jwt.sign({ sub: seller.id, email: seller.email, v: seller.tokenVersion || 0 }, JWT_SECRET, { expiresIn: TOKEN_TTL })
}

// Resolve a Bearer token to an account. Returns { seller } or { error }.
function accountFromToken(token) {
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    const seller = findSellerById(payload.sub)
    if (!seller) return { error: 'Account not found.' }
    if ((payload.v || 0) !== (seller.tokenVersion || 0)) return { error: 'Your password was changed. Please log in again.' }
    return { seller }
  } catch {
    return { error: 'Your session has expired. Please log in again.' }
  }
}

const bearer = (req) => {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') ? header.slice(7) : null
}

// Express middleware: requires a valid Bearer token, attaches req.seller.
// (Every account lives in `sellers`, shop or not — see hasShop in db.js.)
export function requireAuth(req, res, next) {
  const token = bearer(req)
  if (!token) return res.status(401).json({ error: 'Please log in.' })
  const { seller, error } = accountFromToken(token)
  if (error) return res.status(401).json({ error })
  req.seller = seller
  next()
}

// For routes guests may use too (placing an order from a web shop link). No
// token: carry on as a guest. A token that no longer works is still an error,
// so an app user's order never silently drops out of their order history.
export function optionalAuth(req, res, next) {
  const token = bearer(req)
  if (!token) return next()
  const { seller, error } = accountFromToken(token)
  if (error) return res.status(401).json({ error })
  req.seller = seller
  next()
}

// Strip secrets before sending a seller object to the client.
export function publicSeller(s) {
  return {
    id: s.id,
    email: s.email,
    // The person behind the account (prefills checkout); separate from the shop.
    name: s.name || '',
    phone: s.phone || '',
    // How they sign in: an account made with Google may have no password.
    hasPassword: Boolean(s.passwordHash),
    google: Boolean(s.googleId),
    hasShop: Boolean(s.slug),
    slug: s.slug,
    businessName: s.businessName,
    tagline: s.tagline,
    whatsapp: s.whatsapp,
    location: s.location,
    hours: s.hours,
    currency: s.currency,
    deliveryFee: s.deliveryFee,
    category: s.category || 'Other',
    lat: s.lat ?? null,
    lng: s.lng ?? null,
    ecocashNumber: s.ecocashNumber || '',
    ecocashName: s.ecocashName || '',
    planExpiresAt: s.planExpiresAt || null,
    trialEndsAt: s.trialEndsAt || null,
    // Status only — the stored ID document itself is never exposed to clients.
    verification: {
      status: s.verification?.status || 'none',
      idType: s.verification?.idType || null,
      reason: s.verification?.reason || null,
      submittedAt: s.verification?.submittedAt || null,
    },
  }
}
