# Tenga app — how to run it & publish to the Play Store

The app (this `mobile/` folder) talks to the backend in `../server`. You run **both**:
the backend on your PC, and the app on your phone via **Expo Go**.

---

## A. See it on your phone (development)

### 1. Start the backend (PC)
```bash
cd ..            # into the tenga/ root
npm start        # or: npm run dev
```
It listens on port 4000. The platform starts empty — no demo shops or accounts.

### 2. Point the app at your PC
The phone can't see "localhost" — it needs your PC's WiFi address.
- On Windows run `ipconfig` and copy the **IPv4 Address** (e.g. `192.168.1.42`).
- Open `src/config.js` and set `DEV_LAN_IP` to that value.
- Make sure **phone and PC are on the same WiFi**.

### 3. Start the app
```bash
cd mobile
npx expo start
```
A QR code appears. Open **Expo Go** on your phone → scan it. The app loads live.
Every code change reloads instantly.

> Troubleshooting: if it can't connect, your WiFi may block devices talking to each
> other ("AP isolation"). Try a phone hotspot, or run `npx expo start --tunnel`.

---

## B. Test the seller side
- Tap the **🏪 Sell** tab → **Create a shop** (register with your email).
- Add products, set your WhatsApp number, paste your Paynow keys in **Settings**.
- Your shop now appears in the **🛒 Shops** tab for buyers.

> Real payments need Paynow credentials (free at paynow.co.zw → Integrations).
> Without them the app works everywhere except the final "Pay" step.

---

## C. Publish to the Google Play Store (when ready)

You build the app **in the cloud** with EAS — no Android Studio needed.

### 1. One-time setup
```bash
npm install -g eas-cli
eas login                 # use your free expo.dev account
cd mobile
eas build:configure
```

### 2. Set the production API URL
Deploy the backend (Render/Railway), then in `src/config.js` set `PROD_API_URL`
to that URL (e.g. `https://api.tenga.co.zw`).

### 3. Build an Android app
```bash
eas build --platform android --profile production
```
This produces an `.aab` file (the format Google Play wants). Download it from the
link EAS prints.

### 4. Upload to Google Play
- Create a **Google Play Developer account** ($25 one-time) at play.google.com/console.
- Create an app → upload the `.aab` → fill in store listing, screenshots, privacy
  policy → submit for review (usually 1–3 days).

> Tip: while learning, `eas build --profile preview` makes a plain **APK** you can
> install directly on your phone (no Play Store) to share with testers.

---

## What's where
- `App.js` — navigation (Shops tab + Sell tab)
- `src/screens/MarketplaceScreen.js` — browse all shops
- `src/screens/StoreScreen.js` — one shop: cart, checkout, Paynow, confirmation
- `src/screens/AuthScreen.js` — seller register / login
- `src/screens/Dashboard.js` — seller: products, orders, settings, subscription
- `src/api.js`, `src/auth.js`, `src/config.js` — networking & session
