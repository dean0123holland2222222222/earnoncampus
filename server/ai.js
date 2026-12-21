import Anthropic from '@anthropic-ai/sdk'

// AI features use Claude Haiku (cheap, fast) for two low-volume tasks:
//   1. moderate a listing before it goes live
//   2. draft a listing description + category from a name
// If ANTHROPIC_API_KEY is unset, both degrade gracefully (moderation fails open,
// suggestion returns null) so the app runs fine without AI configured.

const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null
const MODEL = 'claude-haiku-4-5'

export const aiEnabled = () => Boolean(client)

// Pull the first {...} JSON object out of a model reply and parse it.
function parseJson(res) {
  const text = (res.content || []).find((b) => b.type === 'text')?.text || ''
  const match = text.match(/\{[\s\S]*\}/)
  return match ? JSON.parse(match[0]) : {}
}

const MOD_SYSTEM =
  'You are a content moderator for EarnOnCampus, a campus marketplace in Zimbabwe where students and local sellers buy and sell. ' +
  'Decide whether a listing may be published. BLOCK listings offering: sexual services or escorts; ' +
  'illegal drugs; weapons; stolen or counterfeit goods; academic cheating (writing, selling, or doing ' +
  "assignments, essays, or exams for someone to submit as their own work); scams; or other illegal or " +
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
    console.error('moderateListing error:', err.message)
    return { allowed: true, reason: 'ai-error' } // don't block sellers on an outage; report/admin is the backstop
  }
}

// Returns { description, category } | null.
export async function suggestListing({ name = '', categories = [] }) {
  if (!client || !name.trim()) return null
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
    if (!json.description) return null
    const category = categories.includes(json.category) ? json.category : null
    return { description: String(json.description).slice(0, 200), category }
  } catch (err) {
    console.error('suggestListing error:', err.message)
    return null
  }
}
