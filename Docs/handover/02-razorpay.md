# 2. Razorpay with Route

The platform has **one** Razorpay account and one key pair. Every online
payment goes through the single checkout page (`orderin-admin` `/pay`), and
Razorpay **Route** sends each restaurant its share. Restaurants never get
their own keys.

1. **Account**: complete Razorpay KYC for the platform's business. Ask
   Razorpay support to enable **Route** on the account.
2. **Keys**: Dashboard → Account & Settings → API keys → generate a live key.
   - Key ID: `razorpay-config/razorpay.env` (`RAZORPAY_KEY_ID`), then
     `node razorpay-config/sync.js` copies it where builds and functions read it.
   - Key secret: `firebase functions:secrets:set RAZORPAY_KEY_SECRET`
     (Google Secret Manager). Never in a file in git.
3. **Linked accounts (one per restaurant)**: Dashboard → Route → Linked
   accounts → create one with the restaurant's legal name, PAN/GST and bank
   account. Copy its `acc_…` ID into the admin panel (Restaurant → Online
   payout account), which stores it server-side (`setRouteAccount`).
   Optional switch there: keep back unpaid platform charges from payouts.
4. **Webhook**: Dashboard → Webhooks → add
   `https://<region>-<project>.cloudfunctions.net/razorpayWebhook`, events
   `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`,
   with a strong secret; store the same secret with
   `firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET`.
5. **Settlements**: Route transfers settle to each restaurant on Razorpay's
   schedule. The platform keeps its platform charge; cash/card orders create
   "owed" lines on the admin's Platform charges page.
6. **Refunds**: issue them in the Razorpay dashboard. The webhook records
   them on the order; a payment taken twice is flagged `needsRefund`.

Details: `razorpay-config/README.md`, `Docs/ROLLOUT_PAYMENTS.md`,
`Docs/ROLLOUT_PLATFORM_DUES.md`.
