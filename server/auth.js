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

export async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash)
}

// `v` is the seller's token version. Bumping it (on a password reset) signs out
// every phone still holding an older token — otherwise someone who got into an
// account would keep their session for 30 days after the owner reset it.
export function signToken(seller) {
  return jwt.sign({ sub: seller.id, email: seller.email, v: seller.tokenVersion || 0 }, JWT_SECRET, { expiresIn: TOKEN_TTL })
}

// Express middleware: requires a valid Bearer token, attaches req.seller.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ error: 'Please log in.' })
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    const seller = findSellerById(payload.sub)
    if (!seller) return res.status(401).json({ error: 'Account not found.' })
    if ((payload.v || 0) !== (seller.tokenVersion || 0)) {
      return res.status(401).json({ error: 'Your password was changed. Please log in again.' })
    }
    req.seller = seller
    next()
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' })
  }
}

// Strip secrets before sending a seller object to the client.
export function publicSeller(s) {
  return {
    id: s.id,
    email: s.email,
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
