# Tenga 🛒

**A marketplace app for small Zimbabwean sellers.** Sellers create a shop, list
products, and get paid online with **EcoCash / OneMoney / card via Paynow**;
buyers browse every shop and order in-app. Paid orders land in the seller's
**WhatsApp**. The platform earns from a small **monthly seller subscription** —
buyers always pay sellers directly (Tenga never touches their money).

## Repo layout

```
tenga/
├── server/          Backend API (Express + lowdb)
│   ├── index.js     Routes: auth, sellers, products, orders, storefronts, subscriptions
│   ├── auth.js      JWT + bcrypt; production JWT_SECRET guard
│   ├── paynow.js    Paynow integration (per-seller credentials)
│   ├── email.js     Password-reset emails (Resend, or console in dev)
│   └── db.js        JSON database (sellers / products / orders)
├── data/db.json     The database file (created on first run)
├── mobile/          The React Native (Expo) app — see mobile/RUNNING.md
├── .env             Backend config (copy from .env.example)
└── SALES-PLAYBOOK.md  How to find and sign up sellers
```

## Run the backend

```bash
npm install
cp .env.example .env      # then set JWT_SECRET (and optionally Paynow / Resend)
npm run dev               # API on http://localhost:4000   (npm start = production mode)
```

The platform starts empty — the first shop is one a real seller creates.

## Run the app

See **[mobile/RUNNING.md](mobile/RUNNING.md)** — run it on your phone via Expo Go
in development, and publish to the Google Play Store via EAS.

## How money flows

- **Buyer → Seller:** each seller enters their own Paynow keys (in the app's
  Settings); checkout uses those, so funds go straight to the seller.
- **Seller → Platform (you):** sellers pay a monthly subscription via the
  platform's own Paynow keys (`OPERATOR_PAYNOW_*`) to keep their shop live.

## Security notes

- `JWT_SECRET` is **required in production** — the server won't start without it.
- Auth endpoints are **rate-limited** (20/IP/15min).
- Passwords are **bcrypt-hashed**; password reset uses single-use, 15-minute,
  hashed 6-digit codes.

When volume grows, swap the lowdb JSON store in `server/db.js` for Postgres —
the routes won't change.
