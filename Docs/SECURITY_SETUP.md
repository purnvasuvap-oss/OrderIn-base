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
| `rateLimits` | `expiresAt` | Sign-in and order limit counters (an hour after their window) |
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
- Check it worked: Firebase console → Firestore → Time-to-live. All five
  rows should say "Serving". Turning one on can take a few minutes to hours.
- Firestore deletes expired documents some time within about a day of the
  expiry, not at the exact moment. The code never relies on that: every
  check compares the expiry time itself.
- TTL deletes are billed as ordinary document deletes. At this volume that
  is well inside the free daily allowance.

## Sign-in and order limits (TODO C5)

These are in code and switch on when the functions are deployed. Each limit
can be changed, or turned off with `0`, in the `.env` of that functions
codebase.

| Limit | Default | `.env` name | Where |
| --- | --- | --- | --- |
| Phone (SMS) sign-ins per number per hour | 5 | `PHONE_SIGNIN_PER_HOUR` | auth-functions `beforeSignIn` |
| Phone sign-ins per number per day | 10 | `PHONE_SIGNIN_PER_DAY` | auth-functions `beforeSignIn` |
| Phone sign-ins per IP per hour | 20 | `PHONE_SIGNIN_PER_IP_HOUR` | auth-functions `beforeSignIn` |
| Diner orders per phone per 10 minutes | 8 | `ORDERS_PER_PHONE_10MIN` | order-functions `placeOrder` |
| Diner orders per table per 10 minutes | 15 | `ORDERS_PER_TABLE_10MIN` | order-functions `placeOrder` |

- Staff and POS orders are never limited.
- Counters are in `rateLimits` (no browser can read or write them). The TTL
  rule deletes old ones (see "Auto-delete" above).
- A refused phone sign-in is logged as `phone_signin_limited` (see
  Docs/MONITORING.md for how to alert on log lines).

Fake diner accounts (TODO C6): `beforeCreate` refuses an account made
directly with a diner password email (`p<digits>@diners.orderin.invalid`).
`beforeSignIn` refuses a non-phone sign-in to one unless the account's
verified phone number is the one in the email. Diners get those emails only
by signing in with an OTP and then setting a password, which is unchanged.
Refusals are logged as `diner_email_refused`.

`beforeCreate` and `beforeSignIn` are Auth **blocking functions**. They need:

1. Firebase console → Authentication → Settings → **Upgrade to Firebase
   Authentication with Identity Platform**. Phone sign-in already bills per
   SMS. The upgrade adds no cost at this size: the free tier covers 50,000
   monthly active users.
2. Deploy auth-functions. The CLI registers both with Auth by itself.
   Check: Authentication → Settings → Blocking functions shows
   `beforeCreate` under "Before account creation" and `beforeSignIn` under
   "Before sign in".

If either fails or is too slow, Auth refuses the sign-up or sign-in. To
switch one off in an emergency, set it to "None" on that settings page. No
deploy is needed.

`beforeSignIn` runs after the diner has typed the SMS code, so it limits
how often one number or one address can sign in. It cannot stop a text
being sent. The console settings under "SMS abuse" stop that.

## Admin panel passcode (TODO C7)

The demo login (`admin` / `123456789`) stays. What changed is where it is
checked:

- **Recommended:** sign the admin in with a Firebase email and password
  (`VITE_ADMIN_AUTH=firebase`, see AUTH_ROLLOUT.md step 3). Firebase Auth
  has its own protection against guessing, and it is free. To keep the
  passcode as an extra screen lock, also set `VITE_ADMIN_SCREEN_LOCK=on`.
- **Passcode only:** build the panel with `VITE_ADMIN_PASSCODE_CHECK=server`
  and leave `VITE_ADMIN_PASSCODE` unset. The panel then sends the username
  and passcode to `adminPasscodeCheck` in auth-functions. That function
  compares them with `ADMIN_USERNAME` and `ADMIN_PASSCODE` in
  `auth-functions/.env` (defaults `admin` / `123456789`).

Either way the server locks out after 5 wrong tries from one IP: 15
minutes, then 1 hour, then 24 hours. Failures are logged as `login_failed`
with `kind: admin_passcode` (see Docs/MONITORING.md).

The passcode check grants no data access by itself. It only opens the
panel's screens. After the Firestore rules are deployed, the panel's data
needs the Firebase admin sign-in. Passcode-only mode is for before that.

Without either setting, the panel keeps the old check inside the app. In
that case the passcode is readable in the built files, and there is no
lockout.
