#!/usr/bin/env node
/**
 * Moves restaurants 5, 6 and 7 from the misspelled IDs to the correct ones:
 *
 *   Restaurant/orderin_restuarant_5  ->  Restaurant/orderin_restaurant_5
 *   Restaurant/orderin_restuarant_6  ->  Restaurant/orderin_restaurant_6
 *   Restaurant/orderin_restuarant_7  ->  Restaurant/orderin_restaurant_7
 *
 * The apps now use the correct spelling, so run this BEFORE deploying them.
 *
 * What it does, for each pair:
 *   1. Copies the restaurant doc and every subcollection, at every depth
 *      (found with listCollections, so nothing is guessed or missed).
 *   2. In every copied string value, replaces the old ID with the new one.
 *   3. Scans the other top-level collections (ledger, payments, ...) for
 *      string fields that mention an old ID and updates them in place.
 *   4. Counts documents in source and copy and reports any difference.
 * It never deletes the old documents. Check the apps, then remove them by
 * hand from the Firebase console if you want.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login     # or set GOOGLE_APPLICATION_CREDENTIALS
 *   node rename-restaurant-ids.js             # dry run: shows what would change
 *   node rename-restaurant-ids.js --apply     # does it
 *
 * Options: --project <id> (default orderin-7f8bc), --only 6 (one restaurant).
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
const ONLY = opt('--only', null);

const PAIRS = ['5', '6', '7']
  .filter((n) => !ONLY || n === ONLY)
  .map((n) => ({ from: `orderin_restuarant_${n}`, to: `orderin_restaurant_${n}` }));

admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();

const OLD_ID_RE = new RegExp(PAIRS.map((p) => p.from).join('|'), 'g');
const NEW_FOR = Object.fromEntries(PAIRS.map((p) => [p.from, p.to]));

/** Deep-replaces old IDs inside string values; keeps Timestamps, refs etc. */
const rewrite = (value) => {
  if (typeof value === 'string') return value.replace(OLD_ID_RE, (m) => NEW_FOR[m]);
  if (Array.isArray(value)) return value.map(rewrite);
  if (value && typeof value === 'object' && value.constructor === Object) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
  }
  if (value instanceof admin.firestore.DocumentReference) {
    const path = value.path.replace(OLD_ID_RE, (m) => NEW_FOR[m]);
    return path === value.path ? value : db.doc(path);
  }
  return value;
};

const mentionsOldId = (value) => JSON.stringify(value, (k, v) =>
  v instanceof admin.firestore.DocumentReference ? v.path : v).match(OLD_ID_RE) !== null;

const stats = { copied: 0, rewrittenValues: 0, outsideUpdates: 0 };
let writer = null;

const copyTree = async (srcRef, dstRef) => {
  const snap = await srcRef.get();
  if (snap.exists) {
    const data = snap.data();
    const next = rewrite(data);
    if (mentionsOldId(data)) stats.rewrittenValues += 1;
    stats.copied += 1;
    if (APPLY) writer.set(dstRef, next);
  }
  for (const col of await srcRef.listCollections()) {
    const docs = await col.listDocuments(); // includes docs that only hold subcollections
    for (const d of docs) await copyTree(d, dstRef.collection(col.id).doc(d.id));
  }
};

const countTree = async (ref) => {
  let n = (await ref.get()).exists ? 1 : 0;
  for (const col of await ref.listCollections()) {
    for (const d of await col.listDocuments()) n += await countTree(d);
  }
  return n;
};

const fixOutsideReferences = async () => {
  for (const col of await db.listCollections()) {
    if (col.id === 'Restaurant') continue;
    const snap = await col.get();
    for (const doc of snap.docs) {
      if (!mentionsOldId(doc.data())) continue;
      stats.outsideUpdates += 1;
      console.log(`  ${APPLY ? 'updating' : 'would update'} ${doc.ref.path}`);
      if (APPLY) writer.set(doc.ref, rewrite(doc.data()));
    }
  }
};

(async () => {
  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'} on project ${PROJECT}`);
  if (APPLY) writer = db.bulkWriter();

  for (const { from, to } of PAIRS) {
    const src = db.collection('Restaurant').doc(from);
    const dst = db.collection('Restaurant').doc(to);
    const srcCount = await countTree(src);
    const dstCount = await countTree(dst);
    console.log(`\n${from} -> ${to}: ${srcCount} source docs, ${dstCount} already at target`);
    if (srcCount === 0) { console.log('  nothing to copy'); continue; }
    if (dstCount > 0 && !args.includes('--merge')) {
      console.log('  target already has data; skipping (re-run with --merge to copy over it)');
      continue;
    }
    const before = stats.copied;
    await copyTree(src, dst);
    console.log(`  ${APPLY ? 'copied' : 'would copy'} ${stats.copied - before} docs`);
  }

  console.log('\nOther top-level collections that mention an old ID:');
  await fixOutsideReferences();

  if (APPLY) {
    await writer.close();
    for (const { from, to } of PAIRS) {
      const a = await countTree(db.collection('Restaurant').doc(from));
      const b = await countTree(db.collection('Restaurant').doc(to));
      console.log(`check ${to}: ${b} docs (source ${a})${b >= a ? '' : '  <-- MISSING DOCS, do not deploy'}`);
    }
  }
  console.log(`\nDocs copied: ${stats.copied}; docs whose text mentioned an old ID: ${stats.rewrittenValues}; outside docs updated: ${stats.outsideUpdates}`);
  if (!APPLY) console.log('Nothing was written. Re-run with --apply.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
