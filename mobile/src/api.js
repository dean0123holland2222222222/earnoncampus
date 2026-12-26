import { API_BASE_URL } from './config'
import { devLog } from './devlog'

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
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data })
  return data
}

// ── Photo uploads ───────────────────────────────────────────────────────────
// Sent with XMLHttpRequest, NOT fetch. Since SDK 58, Expo replaces the global
// fetch with expo/fetch, which cannot send React Native's { uri, name, type }
// file parts — it throws "Unsupported FormDataPart implementation" before
// anything leaves the phone. React Native's own XMLHttpRequest still reads the
// file natively from its uri, so uploads go through it.
//
// One attempt only: like any write, replaying an upload after a timeout could
// duplicate it. The long window is for slow campus uplinks.
const UPLOAD_TIMEOUT_MS = 120000

function filePart(uri, fallbackName) {
  const name = (uri.split('/').pop() || fallbackName).split('?')[0]
  const ext = (/\.(\w+)$/.exec(name)?.[1] || 'jpg').toLowerCase()
  return { uri, name, type: `image/${ext === 'jpg' ? 'jpeg' : ext}` }
}

function postForm(path, form) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}${path}`)
    if (authToken) xhr.setRequestHeader('Authorization', `Bearer ${authToken}`)
    // Do NOT set Content-Type: XHR adds the multipart boundary itself.
    xhr.timeout = UPLOAD_TIMEOUT_MS
    xhr.onload = () => {
      let data = {}
      try { data = JSON.parse(xhr.responseText) } catch { /* empty body */ }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data })
    }
    xhr.ontimeout = () => reject(Object.assign(new Error('Upload timed out'), { name: 'AbortError' }))
    xhr.onerror = () => reject(new Error('Network error'))
    xhr.send(form)
  })
}

async function sendUpload(path, form, what) {
  try {
    return await postForm(path, form)
  } catch (e) {
    devLog('upload-FAILED', `${path} ${e?.name}: ${e?.message}`)
    throw new Error(e?.name === 'AbortError'
      ? `${what} upload timed out. Check your connection and try again.`
      : `Could not send the ${what.toLowerCase()}. Check your connection and try again.`)
  }
}

// Upload a product photo (from expo-image-picker); returns its public URL.
export async function uploadPhoto(uri) {
  const form = new FormData()
  form.append('photo', filePart(uri, `photo-${Date.now()}.jpg`))
  const res = await sendUpload('/upload', form, 'Photo')
  if (!res.ok) throw new Error(res.data.error || 'Photo upload failed.')
  return res.data.url
}

// Send an ID card for verification. Unlike a product photo this returns no URL:
// the document is stored privately and only the operator can ever view it.
export async function uploadIdDocument(uri, idType) {
  const form = new FormData()
  form.append('idType', idType)
  form.append('document', filePart(uri, `id-${Date.now()}.jpg`))
  const res = await sendUpload('/me/verification', form, 'Photo')
  if (!res.ok) throw new Error(res.data.error || 'Could not upload your ID.')
  return res.data.status
}
