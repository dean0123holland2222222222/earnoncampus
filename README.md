# EarnOnCampus 🎓

**A campus marketplace in Zimbabwe, for students and anyone who sells to them.** Sellers create a shop,
list products and services, and get paid **directly via EcoCash** — the app shows
the buyer the seller's own EcoCash number and hands the order off to the seller's
**WhatsApp**. EarnOnCampus never touches the money. The platform earns from a
small **monthly seller subscription** ($5), also paid by EcoCash and activated
manually by the operator.

> The folder is still named `tenga`, the project's original name. Only the name
> changed — this is EarnOnCampus.

## Repo layout

```
tenga/
├── server/          Backend API (Express + lowdb)
│   ├── index.js     Routes: auth, sellers, products, orders, storefronts, reports, admin
│   ├── auth.js      JWT + bcrypt; production JWT_SECRET guard
│   ├── ai.js        Listing moderation + listing helper (Claude; optional)
│   ├── email.js     Password-reset emails (Resend, or console in dev)
│   ├── admin.html   Operator console, served at /admin
│   └── db.js        Data store: Postgres in production, data/db.json locally
├── data/db.json     The local database file (created on first run)
├── docs/            Public web pages (privacy policy, account deletion) for GitHub Pages
├── mobile/          The React Native (Expo) app — see mobile/RUNNING.md
├── .env             Backend config (copy from .env.example)
└── SALES-PLAYBOOK.md  How to find and sign up sellers
```

## Run the backend

```bash
npm install
cp .env.example .env      # then set JWT_SECRET and ADMIN_KEY
npm run dev               # API on http://localhost:4000   (npm start = production mode)
```

Everything else in `.env` is optional in development: leave `DATABASE_URL`,
`IMAGEKIT_*`, `ANTHROPIC_API_KEY` and `RESEND_API_KEY` blank and the app stores
data in `data/db.json`, photos in `data/uploads`, skips AI moderation, and prints
reset codes to the console. **In production all of them are required and the
server refuses to boot without them.**

The platform starts empty — the first shop is one a real seller creates.

## Run the app

See **[mobile/RUNNING.md](mobile/RUNNING.md)** — run it on your phone via Expo Go
in development, and publish to the Google Play Store via EAS.

## How money flows

- **Buyer → Seller:** the app shows the seller's own EcoCash number at checkout.
  The buyer sends the money directly and confirms on WhatsApp. The order is
  recorded as `pending` until the seller marks it paid.
- **Seller → Platform (you):** sellers send $5/month to `OPERATOR_ECOCASH_NUMBER`
  and send proof to `OPERATOR_WHATSAPP`. You then extend their plan from the
  `/admin` console. New sellers get a 14-day free trial, or longer during the
  launch offer: every shop is free until `FREE_UNTIL` (default 2027-03-15, end of
  that day in Zimbabwe). The ID is still due after 14 days.
- **This happens outside the app, always.** Google Play requires its own billing
  for paid features inside an app, so the app never shows the price, never says
  how or where to pay, and has no button that leads to paying. You reach sellers
  yourself (WhatsApp, in person) and extend them in `/admin`; the app only
  reports whether the shop is live. Keep it that way in every change.

## Moderation

The rules (what can't be sold, and how people treat each other) are in
`mobile/src/rules.js` and `docs/rules.html` (served at `/legal/rules.html`).
Signing up and opening a shop both say that the user agrees to them, and the
server records the rules version each seller agreed to (`rulesAccepted`).
Keep the two lists, and the moderation prompt in `server/ai.js`, the same.

Listing text is checked by AI before it goes live (`server/ai.js`): Claude when
`ANTHROPIC_API_KEY` is set, otherwise Google Gemini on its free tier when
`GEMINI_API_KEY` is set, otherwise skipped. Gemini's free allowance is small, so
the check comes first: "Write description with AI" may use only half of the
day's requests (`GEMINI_DAILY_LIMIT`), and edits that don't change a listing's
text aren't checked again. Buyers can report a shop from the
store screen, and reports appear in the `/admin` console, where you can remove a
single listing or suspend a whole seller.

The admin **Accounts** tab lists every account, buyers included, and deletes one
once you type its email: use it for test accounts and for deletion requests sent by
email. It removes exactly what "Delete my account" in the app removes (shop,
listings and their photos, ID photo, chats; orders stay without names).

## Security notes

- `JWT_SECRET` is **required in production** — the server won't start without it.
- Auth endpoints are **rate-limited**, as are the admin, upload, AI and order
  routes; there's a global ceiling on top.
- Passwords are **bcrypt-hashed**; password reset uses single-use, 15-minute,
  hashed 6-digit codes.
- The admin key is compared in constant time and every rejected attempt is logged.
- **Continue with Google** (`server/google.js`) runs on the server: the app opens
  Google in a browser tab, the server swaps the code for the profile with the client
  secret, and the app then collects its session with a one-time secret it kept, so the
  token never passes through the browser or a deep link. Google linking to an existing
  email drops that account's old password and signs out its phones, because sign-up
  never checked the email (someone could have registered it first).

## Known limits

The whole dataset is stored as one JSON document (one row in Postgres). That is
fine for a campus-sized marketplace, but it rewrites everything on each save —
move `sellers` / `products` / `orders` into real tables before order volume gets
serious.
