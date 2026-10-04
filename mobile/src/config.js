// ── API base URL ────────────────────────────────────────────────────────────
// The phone talks to the backend over the network. In development with Expo Go,
// "localhost" means the PHONE, not your PC — so you MUST use your PC's WiFi IP.
//
// Find your PC's IP:  (Windows) run `ipconfig` and look for "IPv4 Address",
// e.g. 192.168.1.42.  Then set DEV_LAN_IP below to that value.
// Phone and PC must be on the SAME WiFi network.
//
// In production, set PROD_API_URL to your deployed backend (e.g. https://api.tenga.co.zw).

const DEV_LAN_IP = '192.168.1.65' // your PC's IPv4 (auto-detected; update if your WiFi changes)
const DEV_PORT = 4000

const PROD_API_URL = 'https://earnoncampus.onrender.com' // live Render backend

export const API_BASE_URL = __DEV__
  ? `http://${DEV_LAN_IP}:${DEV_PORT}/api`
  : `${PROD_API_URL}/api`

// Where people download the app (used in "Share my shop" messages).
// Replace with your real Play Store URL once published.
export const APP_LINK = 'https://play.google.com/store/apps/details?id=zw.co.earnoncampus.app'

// Google Play requires a reachable privacy policy and a public account-deletion
// page. Both are served from the /docs folder via GitHub Pages — turn Pages on
// for this repo (Settings → Pages → main branch, /docs) before submitting.
export const PRIVACY_URL = 'https://dean0123holland2222222222.github.io/earnoncampus/privacy.html'
export const DELETE_ACCOUNT_URL = 'https://dean0123holland2222222222.github.io/earnoncampus/delete-account.html'
