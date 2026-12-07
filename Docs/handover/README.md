# Handover (TODO F8)

Everything a new owner needs to run OrderIn on their own accounts. Read in
order; tick the checklist at the end.

| Step | Document |
| --- | --- |
| 1 | [Firebase project](01-firebase.md) |
| 2 | [Razorpay with Route](02-razorpay.md) |
| 3 | [Secrets and settings](03-secrets-and-settings.md) |
| 4 | [Build and deploy](04-deploy.md) |
| 5 | [Backups](05-backups.md) |
| 6 | [Monitoring](06-monitoring.md) |
| 7 | [Diner languages](07-languages.md) |
| 8 | [White-label and themes](08-white-label.md) |
| 9 | [Handover checklist](CHECKLIST.md) |

## What is in the repository

| Folder | What it is | Hosting site today |
| --- | --- | --- |
| `orderin_admin` | Platform admin panel and the single `/pay` checkout page | `orderin-admin` |
| `Orderin-*-Theme/orderin_custmer*`, `orderin-Client_Customer/orderin_custmer_1-Olive_green` | 7 diner apps (one per restaurant/theme) | `orderin-customers`, `orderin-customer-1`, `orderin-olive-cstmr`, `orderin-maroon-customer`, `orderin-dessert-customer`, `orderin-green-customer`, `orderin-stadium-customer` |
| `Orderin-*-Theme/order_client*`, `orderin-Client_Customer/order_clients-Olive_green-updated` | 7 staff apps | `orderin-client`, `orderin-client-1`, `orderin-olive-client`, `orderin-maroon-client`, `orderin-dessert-client`, `orderin-green-client`, `orderin-stadium-client` |
| `Orderin-Only-POS/pos-system` | Offline-first POS | `orderin-pos` |
| `auth-functions` | Staff/admin/diner sign-in, section passcodes, Auth blocking checks | functions codebase `auth`, region `asia-south1` |
| `order-functions` | Order pricing and placement, payments, Razorpay webhook, platform charges | codebase `orders`, `asia-south1` |
| `aggregator-functions`, `whatsapp-functions` | Optional add-ons (Swiggy/Zomato, WhatsApp bills). Not deployed | — |
| `shared/` | Code copied into every app by `scripts/sync-shared.js` (edit here, never the copies) | — |
| `firestore.rules`, `firestore.indexes.json` | One rules file and one index file for the whole project | — |
| `scripts/migrations` | One-off data scripts (dry run by default, `--apply` to write) | — |
| `rules-tests` | Firestore rules tests (emulator) | — |

Other docs: `AUTH_ROLLOUT.md` (sign-in rollout order), `Docs/SECURITY_SETUP.md`
(console security checklist), `Docs/ROLLOUT_*.md` (per-feature rollouts),
`Docs/MONITORING.md` (alerts), `BILLING_GUARD.md` (which functions may be deployed).
