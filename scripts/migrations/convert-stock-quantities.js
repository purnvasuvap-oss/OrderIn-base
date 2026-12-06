#!/usr/bin/env node
/**
 * Inventory items stored quantity as text ("12.5 Kgs"). The staff apps now
 * write a number with the unit in its own field: { quantity: 12.5, unit: "Kgs" },
 * and read both shapes, so this migration can run before or after deploying.
 *
 * For every Restaurant/{id}/inventory/{item} whose quantity is a string:
 *   quantity -> the number at the start (0 if none)
 *   unit     -> kept if already set, otherwise the text after the number
 *   quantityText -> the original value, kept for reference
 * Batches (inventory/{item}/batches) already store numbers and are not touched.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node convert-stock-quantities.js            # dry run
 *   node convert-stock-quantities.js --apply    # writes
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

const parse = (text) => {
  const parts = String(text).trim().split(/\s+/);
  const n = parseFloat(parts[0]);
  return { number: Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0, unit: parts.slice(1).join(' ') };
};

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const restaurants = ONLY ? [db.doc(`Restaurant/${ONLY}`)] : (await db.collection('Restaurant').listDocuments());
  let changed = 0;
  let unparseable = 0;
  const writer = db.bulkWriter();
  for (const r of restaurants) {
    const inv = await r.collection('inventory').get();
    for (const d of inv.docs) {
      const q = d.get('quantity');
      if (typeof q !== 'string') continue;
      const { number, unit } = parse(q);
      if (!/^\s*-?\d/.test(q)) unparseable += 1;
      const update = { quantity: number, quantityText: q };
      if (!d.get('unit') && unit) update.unit = unit;
      changed += 1;
      console.log(`${APPLY ? 'update' : 'would update'} ${d.ref.path}: "${q}" ->`, update);
      if (APPLY) writer.update(d.ref, update);
    }
  }
  await writer.close();
  console.log(`\n${changed} item(s) ${APPLY ? 'converted' : 'to convert'}${unparseable ? `; ${unparseable} had no number and become 0 (check them)` : ''}.`);
  if (!APPLY) console.log('Dry run only. Add --apply to write.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
