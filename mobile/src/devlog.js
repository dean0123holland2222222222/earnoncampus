// Development-only error reports. In Expo Go (__DEV__) a failure on the phone
// (a photo that won't load, an upload that fails) is sent to the local
// backend's /dev/log route, which exists only when the server runs with
// LOG_REQUESTS=1 — so it shows up in the server log on the PC.
// In a release build devLog does nothing.
import { API_BASE_URL } from './config'

const ROOT = API_BASE_URL.replace(/\/api$/, '')

export function devLog(event, detail = '') {
  if (!__DEV__) return
  const d = encodeURIComponent(String(detail).slice(0, 400))
  fetch(`${ROOT}/dev/log?e=${encodeURIComponent(event)}&d=${d}`).catch(() => {})
}
