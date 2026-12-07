# 4. Build and deploy

Use Node 22 (`.nvmrc`; `nvm use`). Never run a plain `firebase deploy`:
it deploys everything in that folder's `firebase.json`.

## Checks before any deploy

```sh
node scripts/sync-shared.js --check
node scripts/check-secrets.js --all
# per app you changed
npm ci && npm test && npm run build
# functions and rules (Firestore emulator on 127.0.0.1:8085)
(cd auth-functions && npm ci && npm test)
(cd order-functions && npm ci && npm test)
(cd rules-tests && npm ci && npm test)
node --test shared/billing/*.test.mjs
```

## Functions

Create `functions-deploy.firebase.json` at the repo root (not committed):

```json
{ "functions": [
  { "source": "auth-functions", "codebase": "auth" },
  { "source": "order-functions", "codebase": "orders" }
] }
```

```sh
firebase deploy --only functions:auth,functions:orders --project <project> --config functions-deploy.firebase.json
firebase functions:artifacts:setpolicy --location asia-south1 --project <project>
```

If a function's first create fails, delete it and deploy it again, so it
is created with public (callable) access.

## Apps (hosting)

From each app folder, after creating its `.env.production.local`:

```sh
npm ci && npm run build
firebase deploy --only hosting --project <project>
```

## Indexes and TTL

```sh
cd Orderin-Only-POS/pos-system   # any folder whose firebase.json lists firestore
firebase deploy --only firestore:indexes --project <project>
```

Never add `--force`: it deletes live indexes that are not in the file.

## Rules: always last

Follow `AUTH_ROLLOUT.md` step 6. The rules lock out any app that is not yet
on the new builds, so deploy them only after every app is live and checked:

```sh
firebase deploy --only firestore:rules --project <project>
```

Undo: deploy the previous `firestore.rules` from git.

## Order for a first full deploy

1. Console steps (01-firebase.md), secrets (03).
2. Functions.
3. Admin account + claim.
4. `scripts/migrations/copy-orders-to-documents.js` (create-only; dry run, then
   `--apply`): staff apps read orders from `Restaurant/{id}/orders`, so
   older orders that exist only in `customers/{phone}.pastOrders` must be
   copied first or they won't show on staff screens. Safe to re-run.
5. All apps.
6. `scripts/migrations/migrate-credentials.js` (dry run, then `--apply`).
7. Indexes/TTL.
8. Rules.
