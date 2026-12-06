# Billing settings rollout (platform charge and its GST)

Where the settings live: `Restaurant/{rid}/settings/billing`, field
`platformFee`:

```
platformFee: {
  enabled: true,              // default true
  label: 'Platform charge',   // what customers see; never a tax name
  mode: 'percent',            // or 'flat'
  value: 5,
  appliesTo: ['Online', 'Cash', 'Card'],
  tax: { label: 'GST', rate: 18, included: false }   // optional; false = added on top
}
```

Any field that is missing is filled from the platform defaults in
`shared/billing/billing.mjs` (`DEFAULT_BILLING_CONFIG.platformFee`), so a
document holding only `platformFee.tax` bills 5% "Platform charge" on every
method, plus 18% GST on top.

## What happened on 7 Dec 2026 (live, `orderin-7f8bc`)

`scripts/migrations/set-platform-fee-gst.js` (commit `7d457d1`) was applied to
all 8 restaurants with `set({ platformFee: { tax } }, { merge: true })`, on the
owner's instruction.

- Before the write, a read-only check showed **no restaurant had a
  `platformFee` field**. Seven had no `settings/billing` document at all, and
  `orderin_restaurant_pos` had one with only its own POS fields (`defaultTax`,
  `currency`, `invoicePrefix`...). So there was nothing to wipe.
- In the Admin SDK, `set(..., { merge: true })` merges nested maps field by
  field. It does not replace the whole `platformFee` map. This was checked in
  the emulator: a document holding `platformFee {value, label}` kept both after
  that write.
- Inspect output after the write (`node set-platform-fee-gst.js --inspect`,
  7 Dec 2026): every restaurant has
  `platformFee = {"tax":{"rate":18,"label":"GST","included":false}}`.
- The apps live today (NEWG builds) do not read `settings/billing.platformFee`.
  Only the POS reads its own fields in that document. So the change has no
  effect until the new builds are deployed, and those builds fill in the
  defaults.

## The script now

```
cd scripts/migrations
node set-platform-fee-gst.js --inspect                       # print each restaurant's platformFee; no writes
node set-platform-fee-gst.js                                 # dry run: lists the fields it would set
node set-platform-fee-gst.js --apply --backup ./billing-backup.json
node set-platform-fee-gst.js --repair --apply --backup ./billing-backup.json
```

- It writes with `update({ 'platformFee.tax': ... })` (dotted paths), so only
  the named fields change, never the whole map.
- `--apply` refuses to run without `--backup <file>`. The current
  `platformFee` of every restaurant is saved there first.
- `--repair` also writes any missing `enabled / label / mode / value /
  appliesTo` with the platform defaults, without touching fields already set.
  Optional: the defaults apply anyway. Run it only if you want the values
  stored explicitly. **Run it only when Naruto says so.**
- A restaurant with a different tax already set is skipped unless `--force`.

## Restore from a backup

The backup file holds `{ before: { <rid>: { billingDocExists, platformFee } } }`.
To undo, write each restaurant's `platformFee` back from that file (or
delete `platformFee.tax` with `FieldValue.delete()` for a restaurant that had
none).
