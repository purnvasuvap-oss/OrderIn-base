# 8. White-label and themes (TODO F9)

## What a restaurant can set (admin → restaurant → Settings → White-label)

Saved as `Restaurant/{id}.branding`; the diner app applies it when it loads:

| Setting | Where it shows |
| --- | --- |
| Name shown to diners | Browser tab title, top of every bill/receipt |
| Logo link (`https://…`) | Browser tab icon |
| Theme | A preset palette: maroon, green, stadium, black, red, olive, dessert |
| Colours (background, surface, accent, accentDark, text) | Override single colours of the theme (`--or-*` CSS variables) |
| Currency, number format (locale) | Also copied to `settings/billing` (bill currency) |
| Time zone | Also copied to `settings/billing.invoice.timeZone` (invoice financial year) |

Nothing set: the app looks exactly as before.

Razorpay Route pays out in INR: change the currency only for a restaurant
that does not take online payments through it.

Code: `shared/customer/brand/` (synced to each diner app's `src/brand/`),
admin `orderin_admin/src/components/BrandingCard.tsx`.

## Not done yet: one diner codebase

The TODO asks for one customer codebase plus theme config. Today there are
still 7 diner apps. Their pages (menu, cart, payments, profile, login) were
copied and then changed separately; every one of those files now differs
between the apps, and most colours are written straight into each app's
CSS rather than as variables. Only the maroon, green and stadium apps use
the `--or-*` variables, so colour settings fully apply there; in the
others they reach only the parts that use the variables.

The theme presets and white-label settings above are the configuration a
single codebase would use. Suggested path to one codebase:

1. Pick one app as the base (Maroon: it already uses the variables).
2. Replace hard-coded colours in its CSS with `var(--or-…)`.
3. Move each other restaurant to the base app with `branding.theme` set,
   one at a time, checking each screen against the old app.
4. Point each hosting site at the one build (`VITE_RESTAURANT_ID` per site),
   then delete the old app folder.

Each step needs the owner to look at the screens, so it was not done
without them.
