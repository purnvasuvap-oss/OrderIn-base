# Security setup (console switches)

Settings that live in the Firebase, Google Cloud and Razorpay consoles rather
than in code. Do them before the new builds go live.

## Razorpay

- **Auto-capture must be ON.** Dashboard → Account & Settings → Payment
  capture → automatic capture. `confirmOnlinePayment` and the webhook accept
  only `captured` payments. On manual capture, payments stay "authorized"
  and orders never turn paid. The pay page waits about 10 seconds for a
  payment that is still being captured.
- **Webhook.** Dashboard → Webhooks → add `order-functions`'s
  `razorpayWebhook` URL
  (`https://asia-south1-<project>.cloudfunctions.net/razorpayWebhook`), with
  events `payment.captured` and `order.paid`. Use the secret stored as
  `RAZORPAY_WEBHOOK_SECRET` in Secret Manager
  (`firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET`). This marks
  orders paid even when the diner closes the page. Each event is handled
  once (`webhookEvents/{eventId}`).
- **Route.** Each restaurant's linked account is set in Admin → Restaurant →
  Settings → Online payout account (server-only data). See
  `Docs/ROLLOUT_PAYMENTS.md`.

## App Check

Every callable in `auth-functions` and `order-functions` now refuses calls
without a valid App Check token (TODO C1). That covers staff and admin
login, placing orders, payments and the platform-charge screens. The
Razorpay webhook (called by Razorpay's servers) and the `posOrderDues`
trigger are not callables and are not affected.

All 16 web apps already send a token when `VITE_APPCHECK_SITE_KEY` is set.
The POS now does too.

Order of steps (the owner runs deploys):

1. Firebase console → App Check → Apps. Register each web app with
   **reCAPTCHA Enterprise** and add every domain the app is served from. Copy
   the site key.
2. Put the site key in each app's `.env.production.local` as
   `VITE_APPCHECK_SITE_KEY`, then build and deploy the apps.
3. Firebase console → App Check → APIs. Watch the request metrics for Cloud
   Functions for a day: almost all calls should be "verified".
4. Deploy `auth-functions` and `order-functions`. Enforcement is on by
   default.

If the functions must go out before step 2 is done everywhere, put
`APP_CHECK_ENFORCE=false` in that codebase's `.env` (next to its
`package.json`) for that deploy, then remove it and deploy again once the
apps send tokens. While it is `false`, anyone can call the functions from a
script, which is what App Check is meant to stop.

Local development and tests: the emulators do not check tokens. For a
browser against the real project, use an App Check debug token (Firebase
console → App Check → Apps → Manage debug tokens) and set
`self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` in the browser console once.
