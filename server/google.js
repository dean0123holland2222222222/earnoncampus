// "Continue with Google", done by the server in a secure browser tab, so it
// needs no native Google library or app-signing fingerprints and works in Expo
// Go, the Play build and a browser alike.
//
//   1. The app asks POST /api/auth/google/start { returnTo } and gets back a
//      Google sign-in URL plus an attempt id and a one-time secret.
//   2. It opens that URL in a browser tab (expo-web-browser). Google sends the
//      person back to GET /api/auth/google/callback, where the server swaps the
//      code for their Google profile (over TLS, with the client secret) and
//      finds or creates their account.
//   3. The callback sends the tab back to the app (returnTo?attempt=…). The app
//      then calls POST /api/auth/google/finish { attempt, secret } and gets its
//      session token.
//
// The token never travels through the browser or the deep link: an app that
// grabbed the deep link would have only the attempt id, which is useless
// without the secret the real app kept.
//
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (a "Web application" OAuth
// client whose redirect URI is <PUBLIC_BASE_URL>/api/auth/google/callback).
// Without them the button stays hidden: /api/info says googleSignIn: false.
import crypto from 'node:crypto'
import rateLimit from 'express-rate-limit'
import { findSellerByEmail, save, sellers } from './db.js'
import { publicSeller, signToken } from './auth.js'

const CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim()
const CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET || '').trim()
// Overridable only so tests can stand in a fake Google.
const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com', ...(process.env.GOOGLE_ISSUER ? [process.env.GOOGLE_ISSUER] : [])])

export const googleEnabled = Boolean(CLIENT_ID && CLIENT_SECRET)

const ATTEMPT_TTL = 10 * 60 * 1000 // ten minutes to finish signing in
const MAX_ATTEMPTS = 2000          // in memory: a cap so it can't grow without end
const attempts = new Map()         // id → { secretHash, returnTo, createdAt, accountId?, created?, error? }

// Only back into our own app: the Play build's scheme, or Expo Go while testing.
const RETURN_RE = /^(earnoncampus|exps?):\/\/[^\s]*$/i
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest()
const clip = (v, max) => String(v ?? '').trim().slice(0, max)

function sweep(now = Date.now()) {
  for (const [id, a] of attempts) if (now - a.createdAt > ATTEMPT_TTL) attempts.delete(id)
  while (attempts.size > MAX_ATTEMPTS) attempts.delete(attempts.keys().next().value)
}

const withQuery = (url, params) => url + (url.includes('?') ? '&' : '?') + new URLSearchParams(params).toString()

// The ID token comes straight from Google's token endpoint over TLS, in
// exchange for our client secret, so its signature needn't be checked again
// (OpenID Connect Core 3.1.3.7); its claims still are.
function profileFrom(idToken) {
  const part = String(idToken || '').split('.')[1]
  if (!part) return { error: 'no id_token' }
  let p
  try { p = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) } catch { return { error: 'unreadable id_token' } }
  if (!ISSUERS.has(p.iss)) return { error: 'wrong issuer' }
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud]
  if (!aud.includes(CLIENT_ID)) return { error: 'wrong audience' }
  if (!p.exp || p.exp * 1000 < Date.now() - 60_000) return { error: 'expired' }
  if (!p.sub || !p.email) return { error: 'no email' }
  if (p.email_verified !== true && p.email_verified !== 'true') return { error: 'email not verified' }
  return { sub: String(p.sub), email: clip(p.email, 120).toLowerCase(), name: clip(p.name || [p.given_name, p.family_name].filter(Boolean).join(' '), 80) }
}

// The same Google account always opens the same EarnOnCampus account. A Google
// address that already has an EarnOnCampus account (signed up with a password)
// is linked to it: Google has confirmed they own that email.
//
// Signing up never checks the email, so that password may not be theirs:
// someone could have registered their address first, hoping to read their
// orders and messages later. So linking drops the old password and signs out
// every phone. The owner carries on with Google, and can set a new password
// with "Forgot password?", which goes to the email Google just confirmed.
async function accountFor(profile, newId) {
  let account = sellers().find((s) => s.googleId === profile.sub)
  if (account) return { account }
  account = findSellerByEmail(profile.email)
  if (account) {
    if (account.googleId && account.googleId !== profile.sub) return { error: 'other-google' }
    const hadPassword = Boolean(account.passwordHash)
    account.googleId = profile.sub
    if (hadPassword) {
      account.passwordHash = null
      account.tokenVersion = (account.tokenVersion || 0) + 1
    }
    await save()
    return { account, linked: hadPassword }
  }
  account = {
    id: newId(),
    email: profile.email,
    passwordHash: null, // signs in with Google; can add a password later with "Forgot password?"
    googleId: profile.sub,
    name: profile.name,
    phone: '',
    slug: null,
    businessName: '',
    createdAt: Date.now(),
  }
  sellers().push(account)
  await save()
  return { account, created: true }
}

const page = (title, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;font:16px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;background:#FAFAF9;color:#1A1613}main{max-width:28rem;margin:4rem auto;padding:0 1.25rem}h1{font-size:1.4rem}</style></head>
<body><main><h1>${title}</h1><p>${text}</p></main></body></html>`

export function mountGoogle(app, { newId }) {
  // A campus shares one IP, so count only what fails.
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes and try again.' } })
  const off = (res) => res.status(503).json({ error: 'Google sign-in isn’t set up yet. Use your email instead.' })
  const base = () => (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/+$/, '')
  const redirectUri = () => `${base()}/api/auth/google/callback`

  app.post('/api/auth/google/start', limiter, (req, res) => {
    if (!googleEnabled) return off(res)
    const returnTo = String(req.body?.returnTo || '')
    if (!RETURN_RE.test(returnTo) || returnTo.length > 300) return res.status(400).json({ error: 'Open this from the EarnOnCampus app.' })
    sweep()
    const attempt = crypto.randomBytes(16).toString('hex')
    const secret = crypto.randomBytes(32).toString('hex')
    attempts.set(attempt, { secretHash: sha256(secret), returnTo, createdAt: Date.now() })
    const url = withQuery(AUTH_URL, {
      client_id: CLIENT_ID,
      redirect_uri: redirectUri(),
      response_type: 'code',
      scope: 'openid email profile',
      state: attempt,
      prompt: 'select_account',
    })
    res.json({ url, attempt, secret })
  })

  app.get('/api/auth/google/callback', limiter, async (req, res) => {
    const a = attempts.get(String(req.query.state || ''))
    if (!a || Date.now() - a.createdAt > ATTEMPT_TTL) {
      return res.status(400).type('html').send(page('This sign-in has expired', 'Go back to the EarnOnCampus app and tap “Continue with Google” again.'))
    }
    const back = (status) => res.redirect(302, withQuery(a.returnTo, { attempt: req.query.state, ...(status ? { status } : {}) }))
    if (req.query.error || !req.query.code) { a.error = 'cancelled'; return back('cancelled') }
    try {
      const r = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(req.query.code), client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(10_000),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(`token endpoint ${r.status} ${data.error || ''}`)
      const profile = profileFrom(data.id_token)
      if (profile.error) throw new Error(profile.error)
      const { account, created, linked, error } = await accountFor(profile, newId)
      if (error) { a.error = error; return back('failed') }
      a.accountId = account.id
      a.created = Boolean(created)
      a.linked = Boolean(linked)
      if (created) console.log('Account created with Google')
      return back()
    } catch (err) {
      console.error('Google sign-in failed:', err.message)
      a.error = 'failed'
      return back('failed')
    }
  })

  app.post('/api/auth/google/finish', limiter, (req, res) => {
    const id = String(req.body?.attempt || '')
    const a = attempts.get(id)
    if (!a || Date.now() - a.createdAt > ATTEMPT_TTL) return res.status(404).json({ error: 'That sign-in has expired. Please try again.' })
    const given = sha256(req.body?.secret || '')
    if (!crypto.timingSafeEqual(given, a.secretHash)) return res.status(403).json({ error: 'That sign-in didn’t come from this phone. Please try again.' })
    if (a.error) {
      attempts.delete(id)
      const msg = a.error === 'cancelled' ? 'Google sign-in was cancelled.'
        : a.error === 'other-google' ? 'This email is already linked to a different Google account. Log in with your password instead.'
          : 'Google sign-in didn’t work. Please try again, or use your email.'
      return res.status(400).json({ error: msg, cancelled: a.error === 'cancelled' })
    }
    if (!a.accountId) return res.status(409).json({ error: 'Not signed in with Google yet.', pending: true })
    attempts.delete(id) // one use only
    const account = sellers().find((s) => s.id === a.accountId)
    if (!account) return res.status(404).json({ error: 'That account no longer exists.' })
    res.json({ token: signToken(account), seller: publicSeller(account), created: a.created, linked: a.linked })
  })
}
