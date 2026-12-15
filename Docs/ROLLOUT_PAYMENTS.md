# Payments rollout (server-decided amounts, Razorpay Route)

One Razorpay account and key for the whole platform. Checkout runs only on the
admin `/pay` page. Razorpay Route sends each restaurant its share to its own
linked account.

## How a payment works now

1. The customer app places the order through `order-functions` `placeOrder`
   (or `choosePayment` for confirm-first themes). The server prices it and
   saves `Restaurant/{rid}/orders/{orderId}`.
2. `/pay` sends only `{ rid, orderId }` to `createPaymentOrder`. The server
   reads the order's own `bill.total` and the restaurant's payout account from
   `Restaurant/{rid}/private/payments.routeAccountId` (server-only). It creates
   the Razorpay order with a Route transfer of the restaurant's share.
3. After checkout, `/pay` sends what Razorpay returned to
   `confirmOnlinePayment`. The server checks the signature, then fetches the
   payment and requires all of the following before it marks the order paid
   (both copies):
   - status `captured`;
   - the same Razorpay order;
   - the same amount and currency;
   - matching `notes.rid` and `notes.orderId`.

   It records `paymentsUsed/{paymentId}` and queues the payment in
   `razorpaySettlementQueue`. If the payment isn't captured yet, the page
   retries for about 10 seconds.
4. The staff apps' daily `scheduledRazorpaySettlementSync` (23:30 IST) records
   when Razorpay settles each queued payment.

Removed (TODO A7): the staff functions' browser-facing `createRazorpayOrder` /
`verifyRazorpayPayment` and the hard-coded `ROUTE_LINKED_ACCOUNTS`, together
with the old `/pay` code that took the amount and the split from the URL.
The Razorpay settlement code lives once, in
`shared/payments/razorpayFunctions.js` (copied to each `functions/razorpay.js`).

## Before you start

- Razorpay dashboard: **Auto-capture ON** (Settings → Payment capture).
  Otherwise payments stay "authorized" and orders never turn paid.
- Secrets already in Secret Manager: `RAZORPAY_KEY_SECRET` (and
  `RAZORPAY_WEBHOOK_SECRET` for the webhook).
- `node razorpay-config/sync.js` writes `RAZORPAY_KEY_ID` into
  `order-functions/.env` and each app's env.

## Order of steps

1. **Payout accounts.** Dry run, then apply (owner's go-ahead):
   ```
   cd scripts/migrations
   node set-route-accounts.js            # dry run
   node set-route-accounts.js --apply
   ```
   Applied to live on 7 Dec 2026 for restaurants 1 and 2. Restaurants 6 and 7
   stay empty until they have their own linked account. Set it in Admin →
   Restaurant → Settings → Online payout account. Until then, online payment
   there is refused and diners pay at the counter.
2. **Deploy `order-functions`** (`placeOrder`, `choosePayment`,
   `confirmCounterCode`, `cancelUnpaidOrders`, `createPaymentOrder`,
   `confirmOnlinePayment`, `getRouteAccount`, `setRouteAccount`,
   `razorpayWebhook`).
3. **Deploy the apps**, built with:
   - customer apps: `VITE_ORDER_API=server`, `VITE_DINER_AUTH=otp`. A
     production build stops if `VITE_ORDER_API` is not `server`.
   - staff apps: `VITE_ORDER_API=server` (counter codes from the server),
     `VITE_STAFF_AUTH=server`.
   - admin: `VITE_ADMIN_AUTH=firebase`. `/pay` always uses the server.
4. **Deploy the staff functions** (only `scheduledRazorpaySettlementSync`, plus
   Green's payroll functions). Then delete the old `createRazorpayOrder` and
   `verifyRazorpayPayment` from the project (`firebase functions:delete ...`),
   which are still live today with CORS `*`.
5. **Point the Razorpay webhook** at `order-functions` `razorpayWebhook`
   (events `payment.captured`, `order.paid`, `payment.failed`,
   `refund.processed`). This marks orders paid even if the diner closes the
   page, notes failed attempts on the order (`lastPaymentFailure`) and
   records refunds (`refunds`, `refundedAmount`; a fully refunded duplicate
   payment clears `needsRefund`).
6. **Firestore rules last** (see `AUTH_ROLLOUT.md`): they refuse browser
   writes of orders and payments, so every app must already be on the new
   builds.
