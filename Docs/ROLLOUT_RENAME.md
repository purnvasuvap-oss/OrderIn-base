# Restaurant ID rename rollout (restaurants 5, 6, 7)

The new app builds use `orderin_restaurant_5`, `orderin_restaurant_6` and
`orderin_restaurant_7`. On the live project the data is still under the
misspelled `orderin_restuarant_5/6/7`. If the new builds are deployed first,
Dessert, Green (including payroll) and Stadium look empty.

The script is `scripts/migrations/rename-restaurant-ids.js`.

## Done on 8 December 2026 (the owner's OK)

1. The dry run showed 27, 115 and 28 documents for 5, 6 and 7, nothing at the
   new IDs, and no documents outside `Restaurant/` that mention an old ID.
2. `--apply` with a backup file, kept outside the repository. The check counts
   matched: 27, 115 and 28.
3. The six apps for 5, 6 and 7 (Dessert, Green and Stadium; staff and diner)
   were rebuilt with the new `VITE_RESTAURANT_ID` and deployed. Each site's
   previous version is in the hosting channel `before-rename` (7 days).
4. Checked live: staff sign-in, the passcode sections, the menus, Green Staff
   Management, and the Green diner menu.
5. Then the old `Restaurant/orderin_restuarant_N` trees were deleted, but only
   after checking that every old document was in the backup.

Because the old trees are gone, `--rollback` alone no longer brings them back.
To undo:

- put the old documents back from the backup file;
- redeploy the `before-rename` versions;
- then run `--rollback`.

`restaurantAliases/orderin_restaurant_N` still lists the old ID.

## What the script does

- **Dry run by default.** It prints, for each restaurant, the number of
  documents in each subcollection at the old ID and at the new ID, and the
  number of documents outside `Restaurant/` that mention an old ID. It writes
  nothing.
- **Copies; never moves.** The old `Restaurant/orderin_restuarant_N` tree is
  never changed or deleted.
- **Text in the copy uses the new ID**, except in ledger and payment records.
  Subcollections whose name contains pay, ledger, settle, refund, dues,
  payout, invoice, webhook, razorpay or transaction are copied word for word.
  That includes payroll. The dry run marks these subcollections.
- **Records outside `Restaurant/` are never edited** (for example `orders/`,
  `paymentsUsed/`). They keep the old ID. The script writes
  `restaurantAliases/orderin_restaurant_N = { previousIds: ['orderin_restuarant_N'] }`
  so reports can find them.
- **`--apply` needs `--backup <file.json>`** and refuses to overwrite an
  existing file. Before any write, the file receives every document of the old
  restaurant, plus the current state of every target document that will be
  created or changed.
- If the new ID already has data, that restaurant is skipped unless
  `--merge` is given. With `--merge`, the documents already there are backed
  up first.
- **`--rollback --backup <file.json>`** undoes an apply. It deletes the
  documents the apply created, puts back the ones it changed, and removes the
  alias document.

Tested against the Firestore emulator:
`cd scripts/migrations && FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npm test`.

## Procedure

Do this in a quiet hour, because diners and staff of 5, 6 and 7 must not be
writing during steps 3 to 5.

1. **Backup of the whole database** (on top of the script's own backup).
   This needs a Cloud Storage bucket:
   ```
   gcloud firestore export gs://<your-bucket>/before-rename-$(date +%Y%m%d) --project orderin-7f8bc
   ```
2. **Dry run** and read the counts:
   ```
   cd scripts/migrations
   npm install
   node rename-restaurant-ids.js
   ```
   Check that each source count looks right, that the new IDs show
   `already at target: none`, and which subcollections are copied word for
   word.
3. **Apply:**
   ```
   mkdir -p ~/orderin-backups
   node rename-restaurant-ids.js --apply --backup ~/orderin-backups/rename-$(date +%Y%m%d).json
   ```
   Every `check orderin_restaurant_N` line must show the same number as its
   source and no `MISSING`. Keep the backup file outside the repository; it
   holds restaurant data. (Backups saved in `scripts/migrations/` by mistake
   are gitignored.)
4. **Deploy** the new builds (the apps that use 5, 6 and 7), with
   `VITE_RESTAURANT_ID` set as in Docs/ROLLOUT_ENV.md.
5. **Check** each of the three restaurants: menu, staff login, orders, and
   Green payroll.
6. If something is wrong, redeploy the previous builds and roll back:
   ```
   node rename-restaurant-ids.js --rollback --backup ~/orderin-backups/rename-YYYYMMDD.json
   ```
7. After a few weeks without problems, the old `orderin_restuarant_N`
   documents can be deleted by hand from the Firebase console. This is
   optional; nothing reads them.

## Known gap

Documents outside `Restaurant/` keep the old ID, for example top-level
`orders/` written before the rename. Screens that list them by restaurant
(order history, the admin ledger) show only new orders under the new ID
until they also look up `restaurantAliases/{id}.previousIds`. That read is
not built yet.
