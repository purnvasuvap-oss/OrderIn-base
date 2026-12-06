#!/usr/bin/env node
/**
 * Moves each restaurant's bank details (account number, IFSC) out of the
 * restaurant document, which diners can read, into
 * Restaurant/{id}/private/bank, which only admins can read. The restaurant
 * document keeps a yes/no flag, bankDetailsSet, so the payment page can still
 * say "Account details: configured".
 *
 * Safe to run more than once. Run it after the admin panel with this change
 * is deployed (it reads the new place, falling back to the old one).
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node move-bank-details.js            # dry run: lists restaurants, prints no numbers
 *   node move-bank-details.js --apply    # writes
 * Options: --project <id> (default orderin-7f8bc), --restaurant <id> (one only).
 */
'use strict';

const admin = require('firebase-admin');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PROJECT = opt('--project', 'orderin-7f8bc');
const ONLY = opt('--restaurant', null);

// Old field names seen in the data, mapped to where they go.
const FIELDS = { account: 'account', bankAccount: 'account', IFSC: 'IFSC', ifsc: 'IFSC' };

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const { FieldValue } = admin.firestore;
  const docs = ONLY ? [await db.collection('Restaurant').doc(ONLY).get()] : (await db.collection('Restaurant').get()).docs;
  let moved = 0;
  for (const snap of docs) {
    if (!snap.exists) continue;
    const data = snap.data() || {};
    const present = Object.keys(FIELDS).filter((k) => k in data);
    if (!present.length) continue;
    const bank = {};
    for (const k of present) {
      const v = String(data[k] ?? '').trim();
      if (v && !bank[FIELDS[k]]) bank[FIELDS[k]] = v;
    }
    const isSet = Boolean(bank.account || bank.IFSC);
    console.log(`${snap.id}: ${present.join(', ')}${isSet ? '' : ' (empty)'}${APPLY ? ' -> moved' : ''}`);
    if (!APPLY) continue;
    const batch = db.batch();
    if (isSet) batch.set(snap.ref.collection('private').doc('bank'), { ...bank, movedAt: FieldValue.serverTimestamp() }, { merge: true });
    const update = { bankDetailsSet: isSet };
    for (const k of present) update[k] = FieldValue.delete();
    batch.update(snap.ref, update);
    await batch.commit();
    moved += 1;
  }
  console.log(APPLY ? `Done: ${moved} restaurant(s) updated.` : 'Dry run. Re-run with --apply to move them.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
