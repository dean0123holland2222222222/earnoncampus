import { TurboModuleRegistry } from 'react-native'

// ── API base URL ────────────────────────────────────────────────────────────
// In development the backend runs on the same PC as the Expo server, so the app
// uses whatever address Expo Go loaded it from. That keeps working when the
// PC's address changes: PC hotspot, phone hotspot or shared Wi-Fi.
//
// In production it always uses PROD_API_URL.

const FALLBACK_HOST = '192.168.137.1' // the PC's own Mobile Hotspot address
const DEV_PORT = 4000

function devHost() {
  try {
    const url = TurboModuleRegistry.get('SourceCode')?.getConstants().scriptURL
    return /^https?:\/\/([^/:]+)/.exec(url || '')?.[1] || FALLBACK_HOST
  } catch {
    return FALLBACK_HOST
  }
}
const DEV_ROOT = __DEV__ ? `http://${devHost()}:${DEV_PORT}` : ''

const PROD_API_URL = 'https://earnoncampus.onrender.com' // live Render backend

export const API_BASE_URL = __DEV__
  ? `${DEV_ROOT}/api`
  : `${PROD_API_URL}/api`

// The backend also serves each shop as a web page (server/web), so a buyer
// tapping a link in a WhatsApp group can order without installing anything.
const WEB_BASE = __DEV__ ? DEV_ROOT : PROD_API_URL
export const shopLink = (slug) => `${WEB_BASE}/s/${encodeURIComponent(slug)}`

// Photos saved during development keep the PC address they were uploaded to, so
// point them at the current one. Live photos are left alone.
export const photoUrl = (uri) => (__DEV__ && uri ? uri.replace(/^http:\/\/\d+(?:\.\d+){3}:4000(?=\/)/, DEV_ROOT) : uri)

// Where people download the app. Replace with your real Play Store URL once published.
export const APP_LINK = 'https://play.google.com/store/apps/details?id=zw.co.earnoncampus.app'

// Google Play requires a reachable privacy policy and a public account-deletion
// page. The backend serves both from the /docs folder at /legal, so they go
// live with every deploy (no separate GitHub Pages step).
export const PRIVACY_URL = `${PROD_API_URL}/legal/privacy.html`
export const DELETE_ACCOUNT_URL = `${PROD_API_URL}/legal/delete-account.html`
export const RULES_URL = `${PROD_API_URL}/legal/rules.html`
