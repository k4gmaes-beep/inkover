# Inkover

A browser extension and admin dashboard that keep passwords, payment details and client data out of AI tools. For teams of up to 50 people.

## Run it

Needs Node 22.13 or newer. There is nothing to install.

```bash
npm start
```

Open http://localhost:3000 and create an account. Without Stripe keys, checkout is simulated and no card is charged.

```bash
npm test
```

`test/e2e.mjs` also drives the real extension in Chromium. It needs Playwright; see the top of the file.

## How it fits together

```
Browser extension (MV3)               Node server                       Web app
detect.js   finds and redacts   -->   /api/ext/*  enrol, policy,  <--   /app  activity, rules,
content.js  paste, drop, send         counts only                       people, report, billing
background  syncs, retries            SQLite, sessions, Stripe          no build step
```

| Path | What it does |
| --- | --- |
| `extension/detect.js` | Detection engine. The extension, the web demo and the tests all use this one file. |
| `extension/tools.js` | The AI sites that are watched. The extension manifest is generated from it. |
| `extension/content.js` | Intercepts paste, drop, Enter, Send and file selection on those sites. |
| `server/plans.js` | Prices, limits, trial length and what each plan unlocks. |
| `server/billing.js` | Stripe Checkout, plan changes, customer portal, webhooks. |
| `server/api.js` | Every API route. Each query is scoped to the signed-in company. |
| `public/` | Web app, plain ES modules. |

Prompt text never reaches the server. The extension sends the tool, action, category and count, and the events table has no column for content.

## Paywall

1. Signup starts a 7-day trial with every feature and no card.
2. When it ends, paid routes return 402, the dashboard shows the plans, and the extension shows OFF.
3. Checkout runs on Stripe. Access starts on return and is kept in step by webhooks.
4. Switching plans charges the difference at once. Cards, invoices and cancellation are in the Stripe portal.

## Go live with Stripe

1. Copy `.env.example` to `.env`. Set `STRIPE_SECRET_KEY`, `APP_URL` (https) and `NODE_ENV=production`.
2. In Stripe, add a webhook to `https://your-domain/api/stripe/webhook` for `checkout.session.completed` and `customer.subscription.*`. Put its secret in `STRIPE_WEBHOOK_SECRET`.
3. Save the customer portal settings once in the Stripe dashboard, with cancellation on and plan switching off (the app handles switching).

Prices are sent from `server/plans.js`, so there are no products to create. A Dockerfile is included; mount a volume at `/data`.

## Publish to the Chrome Web Store

```bash
APP_URL=https://your-domain npm run build:store
```

Upload `dist/inkover-store.zip`. This copy has no company built in, so people type an invite code (or paste their invite link) in the popup. Once it is live, set `EXTENSION_STORE_URL` and the invite pages switch from the zip download to the store link and code.

## Before charging customers

- Publish the extension to the Chrome Web Store. "Load unpacked" is fine for pilots only. Store review will ask about access to AI sites.
- Test on the live AI sites and repeat regularly. Sites change their editors.
- Add email: verification, self-service password reset, trial reminders. Until then: `npm run reset-password -- someone@company.com`.
- Add terms, a privacy policy, and advice for customers on telling staff. Some countries require notice or consultation before monitoring.
- Back up the SQLite file. The rate limiter is in memory, so run one server process.

## Known limits

Desktop and mobile apps, browsers without the extension, AI tools not in `tools.js`, and the contents of uploaded files are not covered. Detection is pattern-based: it does not recognise personal names unless you list them. Someone determined can remove the extension; this prevents mistakes, not malice.
