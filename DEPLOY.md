# EarnOnCampus — Deploy to real users (strictly-free stack)

This takes the app from "works on my WiFi" to "anyone can install and use it."
Everything here is free. You'll create a few accounts; I've built the code to use them.

**The stack:** Neon (Postgres, data) · ImageKit (product photos) · Render (backend hosting) · EAS (app build) · Google Play (distribution).

---

## Step 1 — Database (Neon, free)
1. Sign up at **neon.tech** → create a project (any name, pick a region near Zimbabwe, e.g. EU).
2. Copy the **connection string** (looks like `postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`).
3. Keep it — it becomes the `DATABASE_URL` env var in Step 4.

## Step 2 — Photo storage (ImageKit, free — reachable in Zimbabwe, no card)
1. Sign up at **imagekit.io** (free tier, no credit card).
2. Open the dashboard → **Developer options** → **API keys**. Copy three values:
   - **Public key**  → `IMAGEKIT_PUBLIC_KEY`
   - **Private key** → `IMAGEKIT_PRIVATE_KEY`
   - **URL endpoint** (e.g. `https://ik.imagekit.io/your_id`) → `IMAGEKIT_URL_ENDPOINT`
3. Keep them — they become the `IMAGEKIT_*` env vars in Step 4.

## Step 3 — Deploy the backend (Render, free)
1. Push this repo to GitHub (the `tenga` folder, including `server/`).
2. On **render.com** → New → **Web Service** → connect the repo.
   - **Root directory:** (repo root, where `package.json` is)
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
3. Add the environment variables (Step 4) and deploy. Render gives you a public URL
   like `https://earnoncampus.onrender.com`.

## Step 4 — Environment variables (set on Render)
| Variable | Value |
|---|---|
| `DATABASE_URL` | from Neon (Step 1) |
| `IMAGEKIT_PUBLIC_KEY` / `IMAGEKIT_PRIVATE_KEY` / `IMAGEKIT_URL_ENDPOINT` | from ImageKit (Step 2) |
| `JWT_SECRET` | a long random string (e.g. run `openssl rand -hex 32`) |
| `PUBLIC_BASE_URL` | your Render URL, e.g. `https://earnoncampus.onrender.com` |
| `NODE_ENV` | `production` |
| `ADMIN_KEY` | a secret for the `/admin` console |
| `OPERATOR_ECOCASH_NUMBER` / `OPERATOR_WHATSAPP` | your EcoCash number for seller subscriptions (e.g. `07XXXXXXXX` / `2637XXXXXXXX`) |
| `OPERATOR_EMAIL` | optional — your email, to be notified when a seller submits an ID for review |
| `APP_DOWNLOAD_URL` | optional — the Play Store link; once set, shop web pages show "Get the app" |
| `ANTHROPIC_API_KEY` | optional — enables AI moderation + listing helper (Claude Haiku, paid). Blank = AI off, unless Gemini is set |
| `GEMINI_API_KEY` | optional, free — the same AI features on Google's free Gemini tier, used only when `ANTHROPIC_API_KEY` is blank. Get it at **aistudio.google.com → Get API key** (pick the `earnoncampus` project). On the free tier Google may use the listing text sent to improve its products |
| `GEMINI_MODEL` / `GEMINI_DAILY_LIMIT` | optional — default `gemini-3.5-flash-lite` / `20`. Set the limit to the requests-per-day AI Studio shows for that model (AI Studio → Rate limits). "Write with AI" may use half; listing checks keep the rest |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional — turns on **Continue with Google** (see below). Blank = the button stays hidden |
| `RESEND_API_KEY` / `EMAIL_FROM` | optional, for password-reset emails. With Resend's default `onboarding@resend.dev` sender, mail only reaches **your own** Resend account email. Until you verify a domain, use **Admin → Sellers → Reset code** and send the code on WhatsApp |

### Continue with Google (free)
The server does the Google side itself, so this needs no Android fingerprints and
works in Expo Go and the Play build alike.
1. Go to **console.cloud.google.com** → create a project (e.g. "EarnOnCampus").
2. **Google Auth Platform → Branding**: app name *EarnOnCampus*, your support email,
   home page `https://earnoncampus.onrender.com`, privacy policy
   `https://earnoncampus.onrender.com/legal/privacy.html`. If it asks for an
   authorized domain, add `earnoncampus.onrender.com`.
3. **Audience**: *External*, then **Publish app** (status *In production*). While it
   says *Testing*, only the test users you list can sign in. The app asks only for
   name and email, so publishing needs no Google review.
4. **Clients → Create client** → type **Web application**. Under *Authorized redirect
   URIs* add exactly `https://earnoncampus.onrender.com/api/auth/google/callback`.
5. Copy the **Client ID** and **Client secret** into Render as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and save (Render redeploys). `/api/info` then shows
   `"googleSignIn": true` and the button appears in the app.

> Render free tier sleeps after ~15 min idle (first request then takes ~30s to wake).
> **Keep it awake for free:** create a free monitor at **cron-job.org** or **uptimerobot.com**
> (no card) that GETs `https://<your-render-url>/health` every 10 minutes. Photos load from
> ImageKit's CDN regardless, so only the first data request after a nap is ever slow.

## Step 5 — Point the app at the live backend
In `mobile/src/config.js`, set:
```js
const PROD_API_URL = 'https://earnoncampus.onrender.com' // your Render URL
```
(no `/api` — the code adds it).

## Step 6 — Build the app (EAS)
```bash
npm install -g eas-cli
cd mobile
eas login                     # free expo.dev account
eas init                      # creates the EAS project + project ID
eas build -p android --profile preview     # → installable APK to share
```
Download the APK from the link EAS prints. WhatsApp it to your first users — they
install it directly (they may need to allow "install from unknown sources").

## Step 7 — Google Play (when the APK pilot looks good)
1. Create a **Google Play Developer account** ($25 one-time) at play.google.com/console.
2. The two pages Google Play requires are served by the backend itself (from `/docs`),
   so they're live as soon as the backend deploys. Check both open before submitting:
   - privacy policy → `https://earnoncampus.onrender.com/legal/privacy.html`
   - account deletion → `https://earnoncampus.onrender.com/legal/delete-account.html`

   The app links to these (`mobile/src/config.js`). GitHub Pages is no longer needed.
3. Build the store bundle: `eas build -p android --profile production` → gives an `.aab`.
4. In Play Console: create the app → upload the `.aab` → fill the listing
   (name "EarnOnCampus", description, screenshots, the privacy policy URL) → submit for review (1–3 days).
5. **Data safety form** — declare what the app actually collects, or the listing
   can be pulled later: email address, name, phone number, physical address
   (delivery), photos, approximate location (seller shop pin), app interactions,
   **in-app messages** (the Inbox chats), **purchase history** (orders, and the
   EcoCash code a buyer may type after paying), and **government ID / student ID photos** (collected for seller verification,
   stored privately, kept while the account exists). Play treats ID documents as
   sensitive, so the listing and policy must both describe why you collect them.
   Say data is encrypted in transit, that users can request deletion, and paste
   the deletion URL from step 2.
6. **Before review**, so the app isn't rejected:
   - **App access:** give Google a test buyer login and a test seller login (the
     seller's ID approved in `/admin`), both on the live server.
   - **Rules:** they are at `/legal/rules.html`; the app links to them at sign-up,
     on Start selling and in the You tab.
   - **Target audience:** 18 and over (younger groups bring in the Families rules).
     Content rating: users interact and share content. Financial features: none.
   - **No seller price in the app.** Sellers pay outside the app (see the README),
     so the app, the listing and its screenshots must not show the  or how to pay.
   - Have a few real shops live before going to production: an empty marketplace
     can be rejected as having too little content.

---

## Order of operations
Steps 1–6 get a **real installable app** in your hands (free). Do those first,
hand the APK to 3–5 campus users, see if they use it. Only do Step 7 ($25) once
that pilot proves people want it.
