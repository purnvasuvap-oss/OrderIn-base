# Handover checklist

Seller and buyer go through this together.

## Accounts and access

- [ ] GitHub repository transferred (or buyer added as admin); seller's access removed.
- [ ] Google Cloud / Firebase: buyer is Owner; seller removed; billing account is the buyer's.
- [ ] Razorpay: buyer's own account and KYC (accounts are not transferable); new key pair; Route enabled.
- [ ] Domain names and DNS (if custom domains) moved to the buyer.
- [ ] Email used for the admin login changed to the buyer's; old admin claim revoked (`set-admin-claim.js <email> --revoke`).

## Secrets rotated after handover

- [ ] Razorpay key secret and webhook secret (Secret Manager) — new values.
- [ ] `ADMIN_PASSCODE` in `auth-functions/.env`; redeploy auth-functions.
- [ ] Every staff login and section passcode reset from the admin panel.
- [ ] Any service account keys deleted (there should be none in use).

## Configuration

- [ ] 01–03 done for the buyer's project; `.env.production.local` per app.
- [ ] Legal pages reviewed by the buyer's lawyer; `legal` details set per restaurant, `reviewed: true`.
- [ ] `LICENSE` replaced with the terms of the sale contract.
- [ ] Platform name, logo and time zone set (white-label settings; the tab title follows the name).
- [ ] Tax names and rates set per restaurant for the buyer's country.

## Running

- [ ] Full deploy done in the order in 04-deploy.md; rules last.
- [ ] Test on the live sites: diner registers (OTP + password), orders, pays online, pays at the counter; staff log in, open Finance/Menu/Inventory, mark an order paid; admin opens Platform charges.
- [ ] Daily backups scheduled; one restore tested (05-backups.md).
- [ ] Alerts from 06-monitoring.md created and a test alert received.
- [ ] Budget alerts set.

## Knowledge

- [ ] Walk-through of `AUTH_ROLLOUT.md`, `Docs/SECURITY_SETUP.md`, `BILLING_GUARD.md`.
- [ ] Open issues and known gaps list handed over (`to_check.md`).
