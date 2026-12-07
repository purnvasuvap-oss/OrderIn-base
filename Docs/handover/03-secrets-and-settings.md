# 3. Secrets and settings

Nothing secret is in git; `node scripts/check-secrets.js --all` checks it
(also in CI and the pre-commit hook in `.githooks`).

## Secret Manager (functions)

| Name | Used by | Set with |
| --- | --- | --- |
| `RAZORPAY_KEY_SECRET` | order-functions | `firebase functions:secrets:set RAZORPAY_KEY_SECRET` |
| `RAZORPAY_WEBHOOK_SECRET` | order-functions | same |
| `SWIGGY_*`, `ZOMATO_*` | aggregator-functions (optional) | same |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | whatsapp-functions (optional) | same |

## Functions `.env` (gitignored, next to each `package.json`)

| Folder | Keys |
| --- | --- |
| `auth-functions/.env` | `ADMIN_USERNAME`, `ADMIN_PASSCODE` (admin panel passcode, checked on the server), `APP_CHECK_ENFORCE` (`false` until App Check is set up), `PHONE_SIGNIN_PER_*` limits |
| `order-functions/.env` | `RAZORPAY_KEY_ID`, `APP_CHECK_ENFORCE`, `ORDERS_PER_*` limits |

## App builds: `.env.production.local` in each app (gitignored)

Copy the app's `.env.example`. Public web values only (they end up in the
browser), never secrets.

| App | Required |
| --- | --- |
| Every app | `VITE_FIREBASE_*` for that app's web app |
| Customer apps | `VITE_RESTAURANT_ID`, `VITE_ADMIN_PAY_URL` (`https://<admin site>/pay`), `VITE_DINER_AUTH=otp`, `VITE_ORDER_API=server` |
| Staff apps | `VITE_RESTAURANT_ID`, `VITE_RESTAURANT_NUMBER`, `VITE_STAFF_AUTH=server`, `VITE_ORDER_API=server` |
| POS | `VITE_RESTAURANT_ID`, `VITE_STAFF_AUTH=server`, optional `VITE_FCM_VAPID_KEY` |
| Admin | `VITE_RAZORPAY_KEY_ID`, `VITE_ADMIN_AUTH=firebase`, `VITE_ADMIN_PASSCODE_CHECK=server`, `VITE_ORDER_API=server` |
| Optional | `VITE_APPCHECK_SITE_KEY` (App Check), `VITE_AUTH_FUNCTIONS_BASE_URL` / `VITE_ORDER_FUNCTIONS_BASE_URL` if functions are not at `https://asia-south1-<project>.cloudfunctions.net`, `VITE_PLATFORM_NAME` |

A production build of a customer app refuses to build without
`VITE_ORDER_API=server`, and every app shows a "not set up" screen without
its restaurant ID: a missing value cannot silently point at someone else's data.

## Per-restaurant settings (admin panel / Firestore)

- Restaurant profile: name, address, phone, email, hours.
- `legal` map on the restaurant document for the legal pages
  (`businessName`, `contactEmail`, `grievanceOfficer`, `jurisdiction`,
  `refundDays`, `reviewed: true` once the lawyer approves).
- Billing settings (taxes, charges), platform charge (admin only), discount
  switches, Route linked account, Google review place ID.

### Tax invoices (optional, off by default)

Staff turn them on in the staff app: Finance → "Extra charges & taxes" →
"Invoice details". This saves `settings/billing.invoice`:

| Field | India example | Notes |
| --- | --- | --- |
| `prefix` | `INV` | 1–4 letters or numbers |
| `legalName`, `address` | the registered business | printed at the top of the bill |
| `taxIdLabel` / `taxId` | `GSTIN` / 15 characters | any label works; GSTIN is format-checked |
| `licenceLabel` / `licence` | `FSSAI` / licence number | |
| `codeLabel` / `code` | `SAC` / `996331` | restaurant service |
| `splitTax` | `true` | shows one `GST 5%` tax as `CGST 2.5%` + `SGST 2.5%` |
| `fyStartMonth` | `4` (April) | `1` = calendar year |

- Numbers look like `INV/26-27/00001`: at most 16 characters (the GST limit)
  up to 99,999 invoices a year.
- The server (order-functions) takes the next number in the same
  transaction that marks the order paid: online (Razorpay), counter code,
  or staff "mark paid". So there are no gaps and no duplicates. Unpaid or
  cancelled orders never use a number.
- Counters: `Restaurant/{rid}/invoiceCounters/{FY}` (`next`). Staff can read
  them; only the server writes them. Never edit or reset one by hand.
- The seller details are copied onto the order (`order.invoice`) when the
  number is given, so old invoices don't change when settings change.
- Not numbered: bills the POS app saves by itself (offline / till sales).
  Use the POS's own bill numbers for those.
