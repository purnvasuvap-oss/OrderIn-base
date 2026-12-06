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

## Auto-delete (TTL) for short-lived records

`firestore.indexes.json` (copied into every app folder by
`scripts/sync-shared.js`) has TTL rules, so Firestore deletes these records
by itself once they expire:

| Collection | Field | What it holds |
| --- | --- | --- |
| `authAttempts` | `expiresAt` | Login and passcode lockout counters (a day after the last lockout ends) |
| `counterCodes` | `expiresAt` | Cash or card counter codes |
| `attendanceKioskCodes` | `deleteAt` | Attendance kiosk codes |
| `attendanceKioskSessions` | `deleteAt` | Attendance kiosk sessions |

**The rules do nothing until they are deployed.** The owner runs, once, from
any one app folder (they all have the same file):

```
firebase deploy --only firestore:indexes --project <project>
```

- If the CLI lists indexes that are "not in the file" and asks whether to
  delete them, answer **No**. They were made in the console and are still
  used. Never add `--force` to this command.
- Check it worked: Firebase console → Firestore → Time-to-live. All four
  rows should say "Serving". Turning one on can take a few minutes to hours.
- Firestore deletes expired documents some time within about a day of the
  expiry, not at the exact moment. The code never relies on that: every
  check compares the expiry time itself.
- TTL deletes are billed as ordinary document deletes. At this volume that
  is well inside the free daily allowance.
