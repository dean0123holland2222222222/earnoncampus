import { API_BASE_URL } from './config'

let authToken = null
export function setAuthToken(token) { authToken = token }

// Thin fetch wrapper. Throws Error(message) on non-2xx so screens can catch + show it.
export async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (auth && authToken) headers.Authorization = `Bearer ${authToken}`

  let res
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Cannot reach the server. Check your internet / that the backend is running.')
  }

  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.')
  return data
}

// Upload a local image (from expo-image-picker) as multipart; returns its public URL.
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
    res = await fetch(`${API_BASE_URL}/upload`, { method: 'POST', headers, body: form })
  } catch {
    throw new Error('Cannot reach the server to upload the photo.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Photo upload failed.')
  return data.url
}
