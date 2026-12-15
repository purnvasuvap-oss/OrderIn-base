# 8. White-label and themes (TODO F9)

## What a restaurant can set (admin → restaurant → Settings → White-label)

Saved as `Restaurant/{id}.branding`; the diner app applies it when it loads:

| Setting | Where it shows |
| --- | --- |
| Name shown to diners | Browser tab title, top of every bill/receipt |
| Logo link (`https://…`) | Browser tab icon |
| Time zone | Copied to `settings/billing.invoice.timeZone` (invoice financial year) |

Nothing set: the app looks exactly as before.

**What is sold as white-label: name, logo, browser tab title and time zone.**
Colours are not offered (owner's decision, 2026-12-07): each diner app keeps
its own colours, and the colour names in the folder names (Red, Black,
Olive, Maroon, Dessert, Green, Stadium) only tell the apps apart. The theme
presets and `--or-*` variables in `brand.js` are not used by the admin card;
saving the card clears any theme or colours stored by an earlier version.

Currency is not offered in the card: the diner apps print "₹" directly in
about 40 places each. `brand.js` has `formatBrandMoney` ready for when the
screens are moved to it (with the one-codebase work below).

Code: `shared/customer/brand/` (synced to each diner app's `src/brand/`),
admin `orderin_admin/src/components/BrandingCard.tsx`.

## Not planned: one diner codebase

There are 7 diner apps, one per look. Merging them into one codebase with
colour themes is not planned, since colours are not part of the sale. The
apps share their common code through `shared/` (`scripts/sync-shared.js`).
