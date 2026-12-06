#!/usr/bin/env node
/**
 * Sets GST on OrderIn's platform charge for every restaurant:
 *   Restaurant/{id}/settings/billing.platformFee.tax =
 *     { label: 'GST', rate: 18, included: false }
 * "included: false" = added on top as its own bill line (owner decision,
 * 2026-12-07): ₹100 food + ₹5 platform charge + ₹0.90 GST = ₹105.90.
 *
 * Only the tax is touched; the charge itself (5%, methods, name) is kept.
 * Restaurants that already have a different tax set are skipped unless
 * --force. Safe to run more than once. Optional: a buyer outside India sets
 * their own tax (or none) in Admin > Platform charge instead.
 *
 * The billing engine that reads this ships with the new app builds; until
 * those are deployed the live apps ignore the field.
 *
 * Usage (from this folder):
 *   node set-platform-fee-gst.js            # dry run
 *   node set-platform-fee-gst.js --apply    # writes
 * Options: --project <id> (default orderin-7f8bc), --rate <n> (default 18),
 *          --included (GST inside the 5% instead of on top), --force.
 */
'use strict';

const admin = require('firebase-admin');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FORCE = args.includes('--force');
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PROJECT = opt('--project', 'orderin-7f8bc');
const RATE = Number(opt('--rate', '18'));
const TAX = { label: 'GST', rate: RATE, included: args.includes('--included') };

const same = (a, b) => a && b && a.label === b.label && Number(a.rate) === Number(b.rate) && (a.included === true) === (b.included === true);

async function main() {
  if (!(RATE > 0 && RATE <= 50)) throw new Error('--rate must be between 0 and 50');
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const restaurants = (await db.collection('Restaurant').get()).docs;
  let written = 0;
  for (const r of restaurants) {
    const ref = r.ref.collection('settings').doc('billing');
    const fee = ((await ref.get()).data() || {}).platformFee || {};
    const current = fee.tax && Number(fee.tax.rate) > 0 ? fee.tax : null;
    if (same(current, TAX)) { console.log(`${r.id}: already set`); continue; }
    if (current && !FORCE) { console.log(`${r.id}: has ${current.label} ${current.rate}% (${current.included ? 'inside' : 'on top'}); skipped, use --force`); continue; }
    console.log(`${r.id}: ${TAX.label} ${TAX.rate}% ${TAX.included ? 'inside the charge' : 'on top'}${APPLY ? ' -> written' : ''}`);
    if (!APPLY) continue;
    await ref.set({ platformFee: { tax: TAX } }, { merge: true });
    written += 1;
  }
  console.log(APPLY ? `Done: ${written} restaurant(s) written.` : 'Dry run. Re-run with --apply to write.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
