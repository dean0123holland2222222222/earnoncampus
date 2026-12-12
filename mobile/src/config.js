// ── API base URL ────────────────────────────────────────────────────────────
// The phone talks to the backend over the network. In development with Expo Go,
// "localhost" means the PHONE, not your PC — so you MUST use your PC's WiFi IP.
//
// Find your PC's IP:  (Windows) run `ipconfig` and look for "IPv4 Address",
// e.g. 192.168.1.42.  Then set DEV_LAN_IP below to that value.
// Phone and PC must be on the SAME WiFi network.
//
// In production, set PROD_API_URL to your deployed backend (e.g. https://api.tenga.co.zw).

const DEV_LAN_IP = '192.168.137.1' // PC Mobile Hotspot address (Windows always uses this); use your Wi-Fi IPv4 instead if the phone joins the same Wi-Fi
const DEV_PORT = 4000

const PROD_API_URL = 'https://earnoncampus.onrender.com' // live Render backend

export const API_BASE_URL = __DEV__
  ? `http://${DEV_LAN_IP}:${DEV_PORT}/api`
  : `${PROD_API_URL}/api`

// The backend also serves each shop as a web page (server/web), so a buyer
// tapping a link in a WhatsApp group can order without installing anything.
const WEB_BASE = __DEV__ ? `http://${DEV_LAN_IP}:${DEV_PORT}` : PROD_API_URL
export const shopLink = (slug) => `${WEB_BASE}/s/${encodeURIComponent(slug)}`

// Where people download the app. Replace with your real Play Store URL once published.
export const APP_LINK = 'https://play.google.com/store/apps/details?id=zw.co.earnoncampus.app'

// Google Play requires a reachable privacy policy and a public account-deletion
// page. The backend serves both from the /docs folder at /legal, so they go
// live with every deploy (no separate GitHub Pages step).
export const PRIVACY_URL = `${PROD_API_URL}/legal/privacy.html`
export const DELETE_ACCOUNT_URL = `${PROD_API_URL}/legal/delete-account.html`
