#!/usr/bin/env node
/**
 * Fills in "about" and "openingHours" on existing restaurants that don't
 * have them yet, with example text you can edit later. Never overwrites a
 * field that already has a value. New restaurants get these from the admin
 * "Add restaurant" form, where they are required.
 *
 * Run rename-restaurant-ids.js --apply first, so restaurants 5–7 are under
 * their correctly spelled IDs.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node add-restaurant-profile-defaults.js           # dry run
 *   node add-restaurant-profile-defaults.js --apply   # writes
 *
 * Options: --project <id> (default orderin-7f8bc).
 *
 * It also lists restaurants that are missing a name, address or phone, which
 * this script does not invent: add those from the Firebase console or ask
 * the restaurant.
 */
'use strict';

const admin = require('firebase-admin');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const i = args.indexOf('--project');
const PROJECT = i >= 0 && args[i + 1] ? args[i + 1] : 'orderin-7f8bc';

const EXAMPLE_HOURS = 'Mon–Fri 11:00 AM – 11:00 PM · Sat–Sun 10:00 AM – 11:30 PM';
const exampleAbout = (name) =>
  `${name || 'We'} ${name ? 'serves' : 'serve'} freshly cooked food made to order. ` +
  'Browse the menu, order from your table and pay the way you like.';

const filled = (v) => typeof v === 'string' && v.trim() !== '';

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const snap = await db.collection('Restaurant').get();
  let changes = 0;
  const missingBasics = [];
  for (const docSnap of snap.docs) {
    const d = docSnap.data();
    if (/^orderin_restuarant_/.test(docSnap.id)) continue; // old spelling; renamed copy is handled instead
    const name = [d.Restaurant_name, d.name, d.restaurantName].find(filled) || '';
    const update = {};
    if (![d.about, d.description].some(filled)) update.about = exampleAbout(name);
    if (![d.openingHours, d.hours].some(filled)) update.openingHours = EXAMPLE_HOURS;
    const missing = [];
    if (!name) missing.push('name');
    if (!filled(d.address)) missing.push('address');
    if (![d.phone, d.contactNumber].some(filled)) missing.push('phone');
    if (missing.length) missingBasics.push(`${docSnap.id}: ${missing.join(', ')}`);
    if (!Object.keys(update).length) continue;
    changes += 1;
    console.log(`${APPLY ? 'update' : 'would update'} ${docSnap.id}:`, update);
    if (APPLY) {
      await docSnap.ref.set({ ...update, profileDefaultsAddedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }
  }
  console.log(`\n${changes} restaurant(s) ${APPLY ? 'updated' : 'would be updated'}.`);
  if (missingBasics.length) {
    console.log('\nStill missing (add these by hand; nothing was invented):');
    missingBasics.forEach((l) => console.log(`  ${l}`));
  }
  if (!APPLY) console.log('\nDry run only. Add --apply to write.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
