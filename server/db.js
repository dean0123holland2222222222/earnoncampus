import { Low } from 'lowdb'
import { JSONFile } from 'lowdb/node'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const defaultData = { sellers: [], products: [], orders: [], reports: [] }

// We keep the whole dataset as one in-memory JSON document (simple, fast for a
// small marketplace) and persist it through a lowdb adapter:
//   • production  → a single JSONB row in Postgres (durable, free on Neon)
//   • local dev   → data/db.json on disk
// The rest of the app is unchanged — only *where* the blob is saved differs.

// Adapter that stores the lowdb document as one row in Postgres.
class PostgresAdapter {
  constructor(connectionString) {
    // pg is imported lazily so local dev doesn't require it.
    this.ready = (async () => {
      const { default: pg } = await import('pg')
      this.pool = new pg.Pool({
        connectionString,
        ssl: { rejectUnauthorized: false },
        max: 3,
        // Neon's free tier suspends after ~5 min idle and drops open sockets;
        // close them ourselves first so we never use a dead connection.
        idleTimeoutMillis: 10_000,
      })
      // Without this listener an idle-client error is an uncaught exception and
      // takes the whole API down. Neon's autosuspend makes that a routine event.
      this.pool.on('error', (err) => console.error('pg pool error:', err))
      await this.pool.query('CREATE TABLE IF NOT EXISTS app_state (id int PRIMARY KEY, data jsonb)')
    })()
  }
  async read() {
    await this.ready
    const r = await this.pool.query('SELECT data FROM app_state WHERE id = 1')
    return r.rows[0]?.data ?? null
  }
  async write(data) {
    await this.ready
    await this.pool.query(
      'INSERT INTO app_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data = $1',
      [data]
    )
  }
}

let adapter
if (process.env.DATABASE_URL) {
  adapter = new PostgresAdapter(process.env.DATABASE_URL)
} else {
  const dataDir = path.join(__dirname, '..', 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  adapter = new JSONFile(path.join(dataDir, 'db.json'))
}

export const db = new Low(adapter, defaultData)

// The first read can land while Neon is still waking from autosuspend. Retry
// rather than crash-looping the service against a cold database.
for (let attempt = 1; ; attempt++) {
  try {
    await db.read()
    break
  } catch (err) {
    if (attempt >= 4) throw err
    console.warn(`Database read failed (attempt ${attempt}), retrying…`, err.message)
    await new Promise((r) => setTimeout(r, attempt * 2000))
  }
}
const wasEmpty = !db.data
if (wasEmpty) {
  db.data = defaultData
  await db.write() // first run only — create the row/file
}

// Writes persist the whole document, so two overlapping saves can interleave and
// lose data. Chain them instead: each save waits for the one before it.
let writeQueue = Promise.resolve()
export async function save() {
  writeQueue = writeQueue.then(() => db.write(), () => db.write())
  await writeQueue
}

// ── tiny query helpers ──────────────────────────────────────────────
export const sellers = () => db.data.sellers
export const products = () => db.data.products
export const orders = () => db.data.orders
// Added after launch, so existing saved data won't have it.
export const reports = () => (db.data.reports ||= [])

export const findSellerByEmail = (email) =>
  db.data.sellers.find((s) => s.email.toLowerCase() === String(email).toLowerCase())

// Buyer-only accounts have slug null: never let an empty lookup match them.
export const findSellerBySlug = (slug) =>
  slug ? db.data.sellers.find((s) => s.slug === slug) : undefined

export const findSellerById = (id) =>
  db.data.sellers.find((s) => s.id === id)

export const productsForSeller = (sellerId) =>
  db.data.products.filter((p) => p.sellerId === sellerId)

export const ordersForSeller = (sellerId) =>
  db.data.orders.filter((o) => o.sellerId === sellerId).sort((a, b) => b.createdAt - a.createdAt)

// A store is "live" (publicly visible + can take orders) while its plan is
// active. Sellers may trade unverified during the free trial, but once the
// trial is over an approved ID is required — so nobody can keep selling to
// students anonymously.
const TRIAL_MS = 14 * 24 * 60 * 60 * 1000

export function trialEndsAt(seller) {
  // Older accounts predate the field; fall back to their signup date.
  return seller.trialEndsAt || (seller.createdAt ? seller.createdAt + TRIAL_MS : 0)
}

export function isVerified(seller) {
  return seller?.verification?.status === 'verified'
}

// One account type for buying and selling: an account becomes a shop when it
// gets a slug (POST /api/me/shop). Accounts made before that split always have one.
export const hasShop = (seller) => Boolean(seller?.slug)

export function isStoreLive(seller) {
  if (!seller || seller.suspended || !hasShop(seller)) return false
  const planActive = seller.planExpiresAt && seller.planExpiresAt > Date.now()
  if (!planActive) return false
  return isVerified(seller) || Date.now() < trialEndsAt(seller)
}
