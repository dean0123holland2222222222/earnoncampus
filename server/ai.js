import Anthropic from '@anthropic-ai/sdk'

// AI features use Claude Haiku (cheap, fast) for two low-volume tasks:
//   1. moderate a listing before it goes live
//   2. draft a listing description + category from a name
// If ANTHROPIC_API_KEY is unset, both degrade gracefully (moderation fails open,
// no suggestion) so the app runs fine without AI configured.

// A seller is waiting on these, so don't let one hang: 12 s a try, one retry.
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 12_000, maxRetries: 1 }) : null
const MODEL = 'claude-haiku-4-5'

export const aiEnabled = () => Boolean(client)

// Why a call failed, in one word, so the app and the admin page can say what
// to do instead of blaming the seller's wording.
function problemOf(err) {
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

// Pull the first {...} JSON object out of a model reply and parse it.
function parseJson(res) {
  const text = (res.content || []).find((b) => b.type === 'text')?.text || ''
  const match = text.match(/\{[\s\S]*\}/)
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
  if (!client) return { allowed: true, reason: 'ai-disabled' }
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 150,
      system: MOD_SYSTEM,
      messages: [{ role: 'user', content: `Name: ${name}\nDescription: ${description}\nCategory: ${category}` }],
    })
    const json = parseJson(res)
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
  if (!client) return { suggestion: null, problem: 'off' }
  if (!name.trim()) return { suggestion: null, problem: 'empty' }
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 300,
      system:
        'You help a seller on EarnOnCampus (a Zimbabwe campus marketplace) write a listing. ' +
        'Given a short product or service name, write a friendly, concrete one-sentence description ' +
        '(max 20 words, no emojis) and choose the single best category from this list: ' +
        `${categories.join(', ')}. Respond with ONLY JSON: {"description": "...", "category": "..."}.`,
      messages: [{ role: 'user', content: name.trim() }],
    })
    const json = parseJson(res)
    if (!json.description) return { suggestion: null, problem: 'empty' }
    const category = categories.includes(json.category) ? json.category : null
    return { suggestion: { description: String(json.description).slice(0, 200), category }, problem: null }
  } catch (err) {
    logFailure('suggestListing', err)
    return { suggestion: null, problem: problemOf(err) }
  }
}

// For the admin page: one tiny real call, to show whether the key works.
export async function checkAi() {
  if (!client) return { ok: false, problem: 'off', model: MODEL }
  try {
    await client.messages.create({ model: MODEL, max_tokens: 5, messages: [{ role: 'user', content: 'Reply with OK.' }] })
    return { ok: true, problem: null, model: MODEL }
  } catch (err) {
    logFailure('checkAi', err)
    return { ok: false, problem: problemOf(err), status: err?.status || null, detail: String(err?.message || '').slice(0, 300), model: MODEL }
  }
}
