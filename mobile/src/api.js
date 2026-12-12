import { API_BASE_URL } from './config'

let authToken = null
export function setAuthToken(token) { authToken = token }

// fetch with a hard timeout (RN fetch can otherwise give up too early on
// Android, or hang forever on a dead link).
function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(timer))
}

// The free-tier backend naps after 15 idle minutes and takes ~30–50s to wake.
// So: try once quickly; if that fails, retry with a window long enough to
// cover a cold start. JSON requests get shorter windows than photo uploads.
//
// Only reads are retried. A timeout does NOT mean the server missed the
// request — on a slow link it usually arrived and the reply was lost — so
// replaying a POST would place the same order twice. Writes get one attempt
// with the full cold-start window instead.
async function resilientFetch(url, opts, { firstMs, retryMs }) {
  const isRead = !opts.method || opts.method === 'GET'
  if (!isRead) return fetchWithTimeout(url, opts, retryMs)
  try {
    return await fetchWithTimeout(url, opts, firstMs)
  } catch {
    return await fetchWithTimeout(url, opts, retryMs)
  }
}

// Thin fetch wrapper. Throws Error(message) on non-2xx so screens can catch + show it.
export async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (auth && authToken) headers.Authorization = `Bearer ${authToken}`

  let res
  try {
    res = await resilientFetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }, { firstMs: 20000, retryMs: 70000 })
  } catch {
    // No reply at all — the phone is offline or the server never answered.
    throw Object.assign(new Error('Cannot reach the server. Check your internet and try again in a moment.'), { offline: true })
  }

  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  // Callers need the status to tell "your session ended" (sign out) apart from
  // "the network failed" (keep the session and retry).
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status })
  return data
}

// Upload a local image (from expo-image-picker) as multipart; returns its public URL.
// Long windows: photos are the biggest thing we ever send, and campus uplinks are slow.
export async function uploadPhoto(uri) {
  const name = (uri.split('/').pop() || `photo-${Date.now()}.jpg`).split('?')[0]
  const ext = (/\.(\w+)$/.exec(name)?.[1] || 'jpg').toLowerCase()
  const type = `image/${ext === 'jpg' ? 'jpeg' : ext}`

  const form = new FormData()
  form.append('photo', { uri, name, type })

  const headers = {}
  if (authToken) headers.Authorization = `Bearer ${authToken}`
  // Note: do NOT set Content-Type — fetch adds the multipart boundary itself.

  let res
  try {
    res = await resilientFetch(`${API_BASE_URL}/upload`, { method: 'POST', headers, body: form },
      { firstMs: 60000, retryMs: 120000 })
  } catch {
    throw new Error('Photo upload timed out. Check your connection and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Photo upload failed.')
  return data.url
}

// Send an ID card for verification. Unlike a product photo this returns no URL:
// the document is stored privately and only the operator can ever view it.
export async function uploadIdDocument(uri, idType) {
  const name = (uri.split('/').pop() || `id-${Date.now()}.jpg`).split('?')[0]
  const ext = (/\.(\w+)$/.exec(name)?.[1] || 'jpg').toLowerCase()
  const type = `image/${ext === 'jpg' ? 'jpeg' : ext}`

  const form = new FormData()
  form.append('idType', idType)
  form.append('document', { uri, name, type })

  const headers = {}
  if (authToken) headers.Authorization = `Bearer ${authToken}`

  let res
  try {
    res = await resilientFetch(`${API_BASE_URL}/me/verification`, { method: 'POST', headers, body: form },
      { firstMs: 60000, retryMs: 120000 })
  } catch {
    throw new Error('Upload timed out. Check your connection and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Could not upload your ID.')
  return data.status
}
