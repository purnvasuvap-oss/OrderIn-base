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
 * Writes ONLY the field platformFee.tax (a dotted-path update), never the
 * whole platformFee map, so enabled / value / label / appliesTo are kept.
 * --repair also restores any missing platformFee fields to the platform
 * defaults (5%, "Platform charge", all methods) without touching ones that
 * are set. See docs/ROLLOUT_BILLING.md.
 *
 * Usage (from this folder):
 *   node set-platform-fee-gst.js --inspect  # prints each restaurant's platformFee, no writes
 *   node set-platform-fee-gst.js            # dry run
 *   node set-platform-fee-gst.js --apply --backup <file.json>   # writes (backup required)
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
const INSPECT = args.includes('--inspect');
const REPAIR = args.includes('--repair');
const BACKUP = opt('--backup', null);
// Platform defaults (shared/billing/billing.mjs DEFAULT_BILLING_CONFIG.platformFee).
const FEE_DEFAULTS = { enabled: true, label: 'Platform charge', mode: 'percent', value: 5, appliesTo: ['Online', 'Cash', 'Card'] };

const same = (a, b) => a && b && a.label === b.label && Number(a.rate) === Number(b.rate) && (a.included === true) === (b.included === true);

async function main() {
  if (!(RATE > 0 && RATE <= 50)) throw new Error('--rate must be between 0 and 50');
  if (APPLY && !BACKUP) throw new Error('--apply needs --backup <file.json> (the current settings are saved there first)');
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const restaurants = (await db.collection('Restaurant').get()).docs;
  const before = {};
  const plans = [];
  for (const r of restaurants) {
    const ref = r.ref.collection('settings').doc('billing');
    const snap = await ref.get();
    const fee = snap.exists ? (snap.data().platformFee ?? null) : null;
    before[r.id] = { billingDocExists: snap.exists, platformFee: fee };
    if (INSPECT) { console.log(`${r.id}: ${snap.exists ? 'platformFee = ' + JSON.stringify(fee) : '(no settings/billing document)'}`); continue; }

    const update = {};
    const current = fee && fee.tax && Number(fee.tax.rate) > 0 ? fee.tax : null;
    if (same(current, TAX)) {
      // already set
    } else if (current && !FORCE) {
      console.log(`${r.id}: has ${current.label} ${current.rate}% (${current.included ? 'inside' : 'on top'}); tax skipped, use --force`);
    } else {
      update['platformFee.tax'] = TAX;
    }
    if (REPAIR) {
      for (const [k, v] of Object.entries(FEE_DEFAULTS)) if (!fee || fee[k] == null) update[`platformFee.${k}`] = v;
    }
    const keys = Object.keys(update);
    console.log(`${r.id}: ${keys.length ? keys.join(', ') : 'nothing to change'}${APPLY && keys.length ? ' -> written' : ''}`);
    if (keys.length) plans.push({ ref, exists: snap.exists, update });
  }
  if (INSPECT) return;
  if (!APPLY) { console.log('Dry run. Re-run with --apply --backup <file.json> to write.'); return; }
  require('fs').writeFileSync(BACKUP, JSON.stringify({ project: PROJECT, at: new Date().toISOString(), before }, null, 2));
  console.log(`Backup of current settings written to ${BACKUP}`);
  for (const { ref, exists, update } of plans) {
    // update() with dotted paths changes only those fields; a missing
    // document is created first (empty) so update() can run.
    if (!exists) await ref.set({}, { merge: true });
    await ref.update(update);
  }
  console.log(`Done: ${plans.length} restaurant(s) written.`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
