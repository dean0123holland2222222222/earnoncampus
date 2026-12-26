import Anthropic from '@anthropic-ai/sdk'
import { db, save } from './db.js'

// AI features, for two low-volume tasks:
//   1. moderate a listing before it goes live
//   2. draft a listing description + category from a name
//
// Two ways to run them, chosen by which key is set on the server:
//   ANTHROPIC_API_KEY  Claude Haiku: paid, about a tenth of a US cent a request.
//                      Used whenever it is set.
//   GEMINI_API_KEY     Google Gemini on Google's free tier: no card needed, but
//                      a small daily allowance, and on the free tier Google may
//                      use what is sent to improve its products (people may read
//                      it). Only listing text is ever sent: name, description and
//                      category, never anyone's personal details.
// With neither, both degrade gracefully (moderation fails open, no suggestion),
// so the app runs fine without AI configured.
//
// The free allowance goes to the listing check first. The description helper
// may use only half of the day's requests (GEMINI_DAILY_LIMIT, default 20), so
// the check always keeps the rest. Once Google says the day's allowance is gone,
// both stop calling until Google resets it at midnight US Pacific time.

// A seller is waiting on these, so don't let one hang: 12 s a try, one retry.
const anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 12_000, maxRetries: 1 }) : null
const GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim()
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim()
// Overridable only so tests can stand in a fake Gemini.
const GEMINI_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '')
const DAILY = Math.max(2, Math.floor(Number(process.env.GEMINI_DAILY_LIMIT)) || 20)
const HELPER_SHARE = Math.floor(DAILY / 2) // the rest is kept for listing checks

const PROVIDER = anthropic ? 'anthropic' : GEMINI_KEY ? 'gemini' : null
const MODEL = PROVIDER === 'gemini' ? GEMINI_MODEL : 'claude-haiku-4-5'

export const aiEnabled = () => Boolean(PROVIDER)

// A failed call, with one word for why, so the app and the admin page can say
// what to do instead of blaming the seller's wording.
class AiError extends Error {
  constructor(problem, message = '', status = null) { super(message || problem); this.problem = problem; this.status = status }
}
function problemOf(err) {
  if (err instanceof AiError) return err.problem
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'key'
  if (err instanceof Anthropic.NotFoundError) return 'model'
  if (err instanceof Anthropic.RateLimitError) return 'busy'
  if (err instanceof Anthropic.APIConnectionError) return 'unreachable'
  if (err instanceof Anthropic.APIError) return err.status === 402 ? 'credit' : err.status >= 500 ? 'unavailable' : 'request'
  return 'unreadable' // the reply wasn't the JSON we asked for
}
function logFailure(where, err) {
  console.error(`${where} failed (${problemOf(err)}${err?.status ? ', HTTP ' + err.status : ''}): ${err?.message}`)
}

// ── Gemini's free allowance ──────────────────────────────────────────────────
// Counted per US Pacific day, because that's when Google resets it. Kept in the
// database so a server that naps and wakes up doesn't forget what it has used.
const pacificDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
function usage() {
  const day = pacificDay()
  if (db.data.aiUsage?.day !== day) db.data.aiUsage = { day, requests: 0, exhausted: false }
  return db.data.aiUsage
}
function counted(u) {
  u.requests++
  save().catch((err) => console.error('Saving AI usage failed:', err.message))
}

async function askGemini({ system, user, maxTokens }) {
  let r
  try {
    r = await fetch(`${GEMINI_URL}/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: user }] }],
        // Room to spare: a reply cut off mid-JSON is useless, and tokens aren't
        // what the free tier runs out of (requests are).
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: Math.max(maxTokens, 1024) },
      }),
      signal: AbortSignal.timeout(12_000),
    })
  } catch (err) {
    throw new AiError('unreachable', err.message)
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const msg = String(data?.error?.message || '')
    if (r.status === 429) {
      // Per-minute limits pass in a minute; the daily one lasts until Google resets it.
      if (/per ?day|PerDay/i.test(msg + JSON.stringify(data?.error?.details || ''))) usage().exhausted = true
      throw new AiError('busy', msg, 429)
    }
    const problem = r.status === 401 || r.status === 403 || (r.status === 400 && /api key/i.test(msg)) ? 'key'
      : r.status === 404 ? 'model' : r.status === 402 ? 'credit' : r.status >= 500 ? 'unavailable' : 'request'
    throw new AiError(problem, msg, r.status)
  }
  const cand = data?.candidates?.[0]
  const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('')
  // Google's own safety filter refused the text itself.
  const blocked = Boolean(data?.promptFeedback?.blockReason) || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(cand?.finishReason)
  return { text, blocked }
}

// One request to whichever AI is set up. `helper` marks a description-helper
// request, which may use only its share of Gemini's free allowance.
async function ask({ system, user, maxTokens, helper = false }) {
  if (PROVIDER === 'anthropic') {
    const res = await anthropic.messages.create({ model: MODEL, max_tokens: maxTokens, ...(system ? { system } : {}), messages: [{ role: 'user', content: user }] })
    return { text: (res.content || []).find((b) => b.type === 'text')?.text || '', blocked: false }
  }
  const u = usage()
  if (u.exhausted) throw new AiError('daily', 'Google’s free allowance for today is used up')
  if (helper && u.requests >= HELPER_SHARE) throw new AiError('daily', `the helper’s share (${HELPER_SHARE} of ${DAILY}) for today is used up`)
  try {
    return await askGemini({ system, user, maxTokens })
  } finally {
    counted(u)
  }
}

// Pull the first {...} JSON object out of a model reply and parse it.
function parseJson(text) {
  const match = String(text || '').match(/\{[\s\S]*\}/)
  return match ? JSON.parse(match[0]) : {}
}

const MOD_SYSTEM =
  'You are a content moderator for EarnOnCampus, a campus marketplace in Zimbabwe where students and local sellers buy and sell. ' +
  // Keep this list in step with the published rules (mobile/src/rules.js, docs/rules.html).
  'Decide whether a listing may be published. BLOCK listings offering: sexual content, sexual services or escorts; ' +
  'drugs, including mbanje (cannabis); weapons, ammunition, explosives or fireworks; medicines or pills, including ' +
  'codeine cough syrup; alcohol, cigarettes, vapes or snuff; stolen or counterfeit goods; academic cheating ' +
  '(leaked exam papers, or writing, selling, or doing assignments, essays, or exams for someone to submit as ' +
  'their own work); loans, betting, forex or crypto schemes, or "double your money" offers; other people\'s IDs, ' +
  'bank cards, registered SIM cards or online accounts; scams; or other illegal or ' +
  'clearly harmful goods and services. ALLOW ordinary student goods and services — food, clothing, thrift, ' +
  'beauty, electronics, repairs, tutoring, proofreading, printing, design, events, airtime, and the like. ' +
  'When unsure and the listing looks like ordinary student commerce, ALLOW it. ' +
  'Respond with ONLY a JSON object: {"allowed": true|false, "reason": "<short reason if blocked>"}.'

// Returns { allowed: boolean, reason: string }. Fails open (allows) if AI is off or errors.
export async function moderateListing({ name = '', description = '', category = '' }) {
  if (!PROVIDER) return { allowed: true, reason: 'ai-disabled' }
  try {
    const res = await ask({ system: MOD_SYSTEM, user: `Name: ${name}\nDescription: ${description}\nCategory: ${category}`, maxTokens: 150 })
    if (res.blocked) return { allowed: false, reason: 'flagged by the safety check' }
    const json = parseJson(res.text)
    return { allowed: json.allowed !== false, reason: json.reason || '' }
  } catch (err) {
    logFailure('moderateListing', err)
    return { allowed: true, reason: 'ai-error' } // don't block sellers on an outage; report/admin is the backstop
  }
}

// Returns { suggestion: { description, category } | null, problem }, where
// problem is null on success, 'off' without a key, 'empty' when the model had
// nothing usable, or a word from problemOf().
export async function suggestListing({ name = '', categories = [] }) {
  if (!PROVIDER) return { suggestion: null, problem: 'off' }
  if (!name.trim()) return { suggestion: null, problem: 'empty' }
  try {
    const res = await ask({
      helper: true,
      maxTokens: 300,
      system:
        'You help a seller on EarnOnCampus (a Zimbabwe campus marketplace) write a listing. ' +
        'Given a short product or service name, write a friendly, concrete one-sentence description ' +
        '(max 20 words, no emojis) and choose the single best category from this list: ' +
        `${categories.join(', ')}. Respond with ONLY JSON: {"description": "...", "category": "..."}.`,
      user: name.trim(),
    })
    if (res.blocked) return { suggestion: null, problem: 'empty' }
    const json = parseJson(res.text)
    if (!json.description) return { suggestion: null, problem: 'empty' }
    const category = categories.includes(json.category) ? json.category : null
    return { suggestion: { description: String(json.description).slice(0, 200), category }, problem: null }
  } catch (err) {
    logFailure('suggestListing', err)
    const problem = problemOf(err)
    // Apps up to vc7 don't know 'daily'. 'request' shows them "isn't working on
    // our side right now, write the description yourself", which is true.
    return { suggestion: null, problem: problem === 'daily' ? 'request' : problem }
  }
}

// For the admin page: one tiny real call, to show whether the key works, plus
// (for Gemini) how much of today's free allowance is used.
export async function checkAi() {
  const base = { provider: PROVIDER, model: MODEL }
  const today = () => (PROVIDER === 'gemini' ? { usage: { ...usage(), dailyLimit: DAILY, helperShare: HELPER_SHARE } } : {})
  if (!PROVIDER) return { ok: false, problem: 'off', ...base }
  try {
    await ask({ user: 'Reply with this JSON: {"ok": true}', maxTokens: 20 })
    return { ok: true, problem: null, ...base, ...today() }
  } catch (err) {
    logFailure('checkAi', err)
    return { ok: false, problem: problemOf(err), status: err?.status || null, detail: String(err?.message || '').slice(0, 300), ...base, ...today() }
  }
}
