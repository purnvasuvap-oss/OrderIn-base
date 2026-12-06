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
  `docs/ROLLOUT_PAYMENTS.md`.
