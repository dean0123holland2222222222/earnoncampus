// ── API base URL ────────────────────────────────────────────────────────────
// The phone talks to the backend over the network. In development with Expo Go,
// "localhost" means the PHONE, not your PC — so you MUST use your PC's WiFi IP.
//
// Find your PC's IP:  (Windows) run `ipconfig` and look for "IPv4 Address",
// e.g. 192.168.1.42.  Then set DEV_LAN_IP below to that value.
// Phone and PC must be on the SAME WiFi network.
//
// In production, set PROD_API_URL to your deployed backend (e.g. https://api.tenga.co.zw).

const DEV_LAN_IP = '192.168.1.159' // your PC's IPv4 (auto-detected; update if your WiFi changes)
const DEV_PORT = 4000

const PROD_API_URL = 'https://your-backend-url.example.com' // ← set when you deploy

export const API_BASE_URL = __DEV__
  ? `http://${DEV_LAN_IP}:${DEV_PORT}/api`
  : `${PROD_API_URL}/api`

// Where people download the app (used in "Share my shop" messages).
// Replace with your real Play Store URL once published.
export const APP_LINK = 'https://play.google.com/store/apps/details?id=zw.co.earnoncampus.app'
