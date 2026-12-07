# Billing Guard

This project should stay on the low-cost Firebase stack:

- Firebase Hosting for static web apps.
- Cloud Firestore for app data.
- Firebase Storage for menu/promotion images.
- Firebase Auth where login/phone auth is required.
- Firebase/Cloud Functions only for Razorpay checkout work.

Allowed deployed functions:

- `createRazorpayOrder`
- `verifyRazorpayPayment`
- `razorpayWebhook` in `/order-functions` (codebase `orders`) is **required**: it marks an online order paid when the diner closes the page before it confirms, records refunds and failed payments, and needs the `RAZORPAY_WEBHOOK_SECRET` secret. It runs only when Razorpay calls it (no schedules) and is capped at 10 instances. Do not delete it.
- `syncRazorpayPayment` (old root functions) is an optional reconciliation helper. Keep it deleted unless exact Razorpay settlement reconciliation is explicitly needed and the billing impact is accepted.
- The daily settlement sync (`scheduledRazorpaySettlementSync`, once a day at 23:30 India time) was approved by the owner on 2026-12-06. It is the only allowed scheduled function: one run a day, nothing more frequent.

Pending billing review (written and tested, **not allowed to deploy yet**):

- `aggregatorWebhook` and `aggregatorStatusPush` in `/aggregator-functions` (Swiggy / Zomato orders). Each runs only when an order arrives or changes, with no schedules or polling, and is capped at 5 instances. The folder is not referenced by any `firebase.json`, so it can't be deployed by accident. After approval, move them to the allowed list above and deploy with `firebase deploy --only functions:aggregator` (see `aggregator-functions/README.md`).

- `sendWhatsAppBill` in `/whatsapp-functions` (sends a paid bill to the customer's WhatsApp). It runs only when a customer taps "Yes, send" on the bill, with no schedules, and is capped at 3 instances and 3 sends per order. Meta also charges for each template message. Until it is approved, the customer apps open WhatsApp on the phone with the bill typed in, which costs nothing. See `whatsapp-functions/README.md`.

- `staffSignIn`, `unlockSection`, `staffSetLoginPassword`, `staffSyncEmployeeLogin`, `staffRemoveEmployeeLogin`, `adminListCredentials`, `adminSetCredential` and `adminDeleteCredential` in `/auth-functions` (server-checked staff logins and passcodes, admin credential screen). Callables only: they run once per login or admin action, with no schedules or triggers, and are capped at 10 instances each. Not referenced by any `firebase.json`. Order of rollout: see `AUTH_ROLLOUT.md`.

- `placeOrder` in `/order-functions` (server-side prices, bill and order number for customer orders). Callable only, once per order placed, capped at 10 instances. Not referenced by any `firebase.json`.

Do not add or deploy these without an explicit billing review:

- App Engine services or versions.
- Cloud SQL instances.
- Firebase Data Connect.
- App Hosting backends.
- Generic Cloud Functions wrappers such as `api`.
- Non-payment background functions.
- Scheduled functions (other than the approved daily settlement sync above).

Use targeted deploys only:

```sh
cd orderin_custmer_1
npm run build
npm run deploy:hosting
```

```sh
cd order_client_11
npm run build
npm run deploy:hosting
npm run deploy:razorpay-functions
```

Avoid plain `firebase deploy` because it deploys every configured product in `firebase.json`.

To stop existing billing sources in Google Cloud Console:

1. Cloud Run Functions: keep `createRazorpayOrder`, `verifyRazorpayPayment` and `razorpayWebhook` (needed for online payments). Delete `syncRazorpayPayment`, `api`, `getSignedPromotionUploadUrl`, and `onPromotionDelete` if they exist and automatic reconciliation is not explicitly needed.
2. App Engine: open App Engine > Versions. Stop or delete any running versions after confirming they are not serving a live URL.
3. Cloud SQL: open SQL. If any instance exists and Data Connect is not used, export/backup it, then stop or delete it.
4. Billing: set budget alerts at low thresholds before deploying new backend services.
