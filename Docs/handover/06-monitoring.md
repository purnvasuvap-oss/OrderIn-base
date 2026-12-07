# 6. Monitoring

Set these up once; details and filters are in `Docs/MONITORING.md` and
`Docs/SECURITY_SETUP.md`.

| What | Where | Alert |
| --- | --- | --- |
| Spend | Billing → Budgets | 50 / 90 / 100% of the monthly budget, by email |
| Failed staff logins and lockouts | Log-based metrics `orderin_login_failed`, `orderin_login_locked` | > 50 in 5 min; > 10 lockouts in 1 h |
| SMS volume | Identity Platform usage, log metric on `phone_signin_limited` | sudden rise (SMS pumping) |
| Function errors | Cloud Monitoring → Cloud Functions → error count for `placeOrder`, `confirmOnlinePayment`, `razorpayWebhook`, `staffSignIn` | > 5 in 10 min |
| Webhook failures | Logs: `razorpayWebhook refused` / `failed` | any 5xx burst |
| Payments needing a refund | Firestore query: `paymentsUsed` where `needsRefund == true` | check weekly; refund in Razorpay |
| Data deletion requests | Admin panel → Data requests | answer within 30 days; check weekly |
| Uptime | Monitoring → Uptime checks on each hosting site and `/pay` | 2 failures in a row |

Daily: the admin dashboard (orders, payments). Monthly: Platform charges
page, settle owed charges, download statements (CSV / PDF).
