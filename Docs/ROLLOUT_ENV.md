# App settings rollout (no built-in project or restaurant)

TODO B2. The web apps used to fall back to the live Firebase project
(`orderin-7f8bc`) and a real restaurant ID whenever a `.env` value was
missing. Someone who forgot one variable would read and write the owner's
live data. That fallback is gone.

## What each app does now

| Situation | Customer and staff apps | Admin | POS |
| --- | --- | --- | --- |
| `vite build` (production) with a value missing | Build stops and lists what is missing | Same (Firebase values only) | Builds; runs offline |
| App opened with a value missing (dev or an old build) | "This app is not set up yet" screen; nothing read or written | Same | Runs fully offline ("Not configured" in the Sync panel) |
| Tests | Use a `demo-` project and the app's restaurant (set in `vitest.config`) | Same | Same |

- All settings are read in one file per app, `src/config/appEnv.js`, which is
  synced from `shared/build/appEnv.js`.
- When something is missing, the app gets the project `demo-not-configured`.
  Firebase never creates real projects whose ID starts with `demo-`, so
  nothing can reach a real database.
- The build check is `productionEnvCheck.mjs`, synced from
  `shared/build/productionEnvCheck.mjs`.
- The POS background-notification worker (`public/firebase-messaging-sw.js`)
  gets its settings in its URL from the app. It holds no project itself.
- `order_client_11/scripts/cleanupStorage.mjs` reads the same `VITE_FIREBASE_*`
  values from the shell and refuses to run without them.

## Required settings

Put these in `.env.production.local` next to each app's `package.json`. The
file is gitignored, so it is never committed. (`.env.local` also works: Vite
reads it for builds too. The admin app's existing `.env.local` holds only the
admin login and Razorpay key today, so the Firebase values must be added
there or in `.env.production.local`.) The full list, with comments,
is in each app's `.env.example`.

```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_MEASUREMENT_ID=      # optional
VITE_RESTAURANT_ID=                # customer, staff and POS apps
VITE_ORDER_API=server              # customer apps (Docs/ROLLOUT_PAYMENTS.md)
```

The Firebase values are in Firebase console > Project settings > Your apps.
Each app is registered separately, so `VITE_FIREBASE_APP_ID` (and sometimes
the API key) differs from app to app. Copy them from the matching app entry.

Restaurant per app:

| App folders (customer and staff) | `VITE_RESTAURANT_ID` |
| --- | --- |
| `Orderin-RED-Theme/*` | `orderin_restaurant_1` |
| `Orderin-Black-Theme/*` | `orderin_restaurant_2` |
| `orderin-Client_Customer/*` | `orderin_restaurant_3` |
| `Orderin-Maroon-Theme/*` | `orderin_restaurant_4` |
| `Orderin-Dessert-Theme/*` | `orderin_restaurant_5` (see below) |
| `Orderin-Green-Theme/*` | `orderin_restaurant_6` (see below) |
| `Orderin-Stadium-Theme/*` | `orderin_restaurant_7` (see below) |
| `Orderin-Only-POS/pos-system` | `orderin_restaurant_pos` |

For restaurants 5, 6 and 7, the live data is still under the misspelled IDs
`orderin_restuarant_5/6/7`. Use the correct spelling above only after the
rename has run (Docs/ROLLOUT_RENAME.md, TODO B3).

## Before the next deploy

1. For every app you deploy, create its `.env.production.local` with the
   values above. Builds without it now stop with a message listing what is
   missing. That is intended.
2. Build. For a customer app the check is
   `npx vite build`, and it must print `built in ...`.
3. Open the deployed site once. If you see "This app is not set up yet",
   a value was empty at build time.

## For a buyer

Create a Firebase project, register one web app per site, and fill in each
app's `.env.production.local` as above. Nothing in the code points at the
original owner's project.
