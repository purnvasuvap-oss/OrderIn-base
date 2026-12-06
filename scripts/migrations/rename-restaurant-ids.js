#!/usr/bin/env node
/**
 * Moves restaurants 5, 6 and 7 from the misspelled IDs to the correct ones:
 *
 *   Restaurant/orderin_restuarant_5  ->  Restaurant/orderin_restaurant_5
 *   Restaurant/orderin_restuarant_6  ->  Restaurant/orderin_restaurant_6
 *   Restaurant/orderin_restuarant_7  ->  Restaurant/orderin_restaurant_7
 *
 * The new app builds use the correct spelling, so this must run BEFORE they
 * are deployed. Full procedure: Docs/ROLLOUT_RENAME.md. Run it only when
 * Naruto says so.
 *
 * Safety rules (TODO B3):
 *  - Dry run by default. It prints document counts per subcollection and
 *    writes nothing.
 *  - --apply refuses to run without --backup <file.json>. Before any write,
 *    it saves to that file: every document of the old restaurant, and the
 *    current state of every target document it will create or change. It
 *    never overwrites an existing backup file.
 *  - It COPIES. The old restaurant documents are never changed or deleted.
 *  - In the copy, old IDs inside text are changed to the new ID, EXCEPT in
 *    ledger and payment records (subcollections whose name looks like
 *    payments, ledger, settlements, refunds, dues, payouts, invoices or
 *    webhooks). Those are copied word for word.
 *  - Top-level collections outside Restaurant/ are never edited. Documents
 *    there that mention an old ID are counted and listed, and they keep the
 *    old ID. For lookups, the script writes restaurantAliases/{newId} =
 *    { previousIds: [oldId] }.
 *  - --rollback --backup <file.json> undoes an apply. It deletes the
 *    documents the apply created, puts back any target document it changed,
 *    and removes the alias documents. The old restaurant was never touched,
 *    so nothing needs restoring there.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node rename-restaurant-ids.js                                   # dry run
 *   node rename-restaurant-ids.js --apply --backup ./rename-backup.json
 *   node rename-restaurant-ids.js --rollback --backup ./rename-backup.json
 * Options: --project <id> (default orderin-7f8bc), --only 6 (one restaurant),
 *          --merge (copy even if the target already has documents; those are
 *          backed up first).
 */
'use strict';

const fs = require('fs');
const admin = require('firebase-admin');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const ROLLBACK = args.includes('--rollback');
const MERGE = args.includes('--merge');
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PROJECT = opt('--project', 'orderin-7f8bc');
const ONLY = opt('--only', null);
const BACKUP = opt('--backup', null);

const PAIRS = ['5', '6', '7']
  .filter((n) => !ONLY || n === ONLY)
  .map((n) => ({ from: `orderin_restuarant_${n}`, to: `orderin_restaurant_${n}` }));

// Ledger and payment records: copied exactly, text never rewritten.
const PROTECTED = /pay|ledger|settle|refund|dues|payout|invoice|webhook|razorpay|transaction/i;

admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();
const { Timestamp, GeoPoint, DocumentReference } = admin.firestore;

const OLD_ID_RE = new RegExp(PAIRS.map((p) => p.from).join('|'), 'g');
const NEW_FOR = Object.fromEntries(PAIRS.map((p) => [p.from, p.to]));
const renamePath = (path) => path.replace(OLD_ID_RE, (m) => NEW_FOR[m]);

/** Deep-replaces old IDs inside string values; keeps Timestamps etc. */
const rewrite = (value) => {
  if (typeof value === 'string') return renamePath(value);
  if (Array.isArray(value)) return value.map(rewrite);
  if (value instanceof DocumentReference) {
    const path = renamePath(value.path);
    return path === value.path ? value : db.doc(path);
  }
  if (value && typeof value === 'object' && value.constructor === Object) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
  }
  return value;
};

const mentionsOldId = (value) => JSON.stringify(value, (k, v) =>
  v instanceof DocumentReference ? v.path : v).match(OLD_ID_RE) !== null;

// ---- backup encoding (keeps Firestore types through JSON) ----
const encode = (v) => {
  if (v instanceof Timestamp) return { __type: 'timestamp', seconds: v.seconds, nanoseconds: v.nanoseconds };
  if (v instanceof GeoPoint) return { __type: 'geopoint', latitude: v.latitude, longitude: v.longitude };
  if (v instanceof DocumentReference) return { __type: 'ref', path: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __type: 'bytes', base64: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
};
const decode = (v) => {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    if (v.__type === 'timestamp') return new Timestamp(v.seconds, v.nanoseconds);
    if (v.__type === 'geopoint') return new GeoPoint(v.latitude, v.longitude);
    if (v.__type === 'ref') return db.doc(v.path);
    if (v.__type === 'bytes') return Buffer.from(v.base64, 'base64');
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  }
  return v;
};

/** Every document under ref (and ref itself if it exists), with data. */
const walk = async (ref, out = [], protectedTree = false) => {
  const snap = await ref.get();
  if (snap.exists) out.push({ ref, data: snap.data(), protected: protectedTree });
  for (const col of await ref.listCollections()) {
    const isProtected = protectedTree || PROTECTED.test(col.id);
    for (const d of await col.listDocuments()) await walk(d, out, isProtected); // includes docs that only hold subcollections
  }
  return out;
};

const countBySubcollection = (docs, rootPath) => {
  const counts = {};
  for (const { ref } of docs) {
    const rest = ref.path.slice(rootPath.length + 1);
    const key = rest ? rest.split('/')[0] : '(restaurant document)';
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
};

const printCounts = (label, counts) => {
  const keys = Object.keys(counts).sort();
  if (!keys.length) { console.log(`  ${label}: none`); return; }
  console.log(`  ${label}:`);
  for (const k of keys) console.log(`    ${k.padEnd(28)} ${counts[k]}${PROTECTED.test(k) ? '  (ledger/payment: copied word for word)' : ''}`);
};

const outsideMentions = async () => {
  const found = [];
  for (const col of await db.listCollections()) {
    if (col.id === 'Restaurant' || col.id === 'restaurantAliases') continue;
    const snap = await col.get();
    for (const d of snap.docs) if (mentionsOldId(d.data())) found.push(d.ref.path);
  }
  return found;
};

async function plan() {
  const pairs = [];
  for (const { from, to } of PAIRS) {
    const srcRoot = db.collection('Restaurant').doc(from);
    const dstRoot = db.collection('Restaurant').doc(to);
    const src = await walk(srcRoot);
    const dst = await walk(dstRoot);
    const entry = { from, to, src, dst, skip: null };
    if (!src.length) entry.skip = 'nothing to copy';
    else if (dst.length && !MERGE) entry.skip = 'target already has data (re-run with --merge to copy over it; those documents are backed up first)';
    pairs.push(entry);
  }
  return pairs;
}

async function dryRunOrApply() {
  if (APPLY && !BACKUP) throw new Error('--apply needs --backup <file.json>. Nothing was written.');
  if (APPLY && fs.existsSync(BACKUP)) throw new Error(`${BACKUP} already exists; choose a new backup file. Nothing was written.`);
  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'} on project ${PROJECT}`);

  const pairs = await plan();
  for (const p of pairs) {
    console.log(`\n${p.from} -> ${p.to}`);
    printCounts(`source (${p.src.length} docs)`, countBySubcollection(p.src, `Restaurant/${p.from}`));
    printCounts(`already at target (${p.dst.length} docs)`, countBySubcollection(p.dst, `Restaurant/${p.to}`));
    if (p.skip) console.log(`  SKIPPED: ${p.skip}`);
    else console.log(`  ${APPLY ? 'copying' : 'would copy'} ${p.src.length} docs (${p.src.filter((d) => d.protected).length} ledger/payment docs word for word)`);
  }

  const outside = await outsideMentions();
  console.log(`\nDocuments outside Restaurant/ that mention an old ID: ${outside.length} (never edited; they keep the old ID)`);
  const byCol = {};
  for (const path of outside) byCol[path.split('/')[0]] = (byCol[path.split('/')[0]] || 0) + 1;
  for (const [c, n] of Object.entries(byCol)) console.log(`  ${c.padEnd(28)} ${n}`);

  const work = pairs.filter((p) => !p.skip);
  if (!APPLY) {
    console.log('\nDry run: nothing was written. To apply: --apply --backup <file.json> (see Docs/ROLLOUT_RENAME.md).');
    return;
  }
  if (!work.length) { console.log('\nNothing to apply.'); return; }

  // 1. Backup first: every target document that will be created or changed.
  const backup = { project: PROJECT, at: new Date().toISOString(), pairs: [] };
  for (const p of work) {
    const existing = new Map(p.dst.map((d) => [d.ref.path, d.data]));
    const targets = p.src.map(({ ref }) => renamePath(ref.path));
    backup.pairs.push({
      from: p.from,
      to: p.to,
      sourceCount: p.src.length,
      // existed: false -> rollback deletes it; true -> rollback restores `before`.
      targets: targets.map((path) => ({ path, existed: existing.has(path), before: existing.has(path) ? encode(existing.get(path)) : null })),
      aliasExisted: (await db.collection('restaurantAliases').doc(p.to).get()).exists,
      // Full copy of the old restaurant too (never changed by this script;
      // kept so the data can be rebuilt from this file alone if needed).
      source: p.src.map(({ ref, data }) => ({ path: ref.path, data: encode(data) })),
    });
  }
  backup.outsideMentions = outside;
  fs.writeFileSync(BACKUP, JSON.stringify(backup, null, 2), { flag: 'wx' });
  console.log(`\nBackup written to ${BACKUP}`);

  // 2. Copy.
  const writer = db.bulkWriter();
  for (const p of work) {
    for (const { ref, data, protected: exact } of p.src) {
      writer.set(db.doc(renamePath(ref.path)), exact ? data : rewrite(data));
    }
    writer.set(db.collection('restaurantAliases').doc(p.to), {
      previousIds: admin.firestore.FieldValue.arrayUnion(p.from),
      renamedAt: admin.firestore.FieldValue.serverTimestamp(),
      by: 'rename-restaurant-ids.js',
    }, { merge: true });
  }
  await writer.close();

  // 3. Check.
  let ok = true;
  for (const p of work) {
    const after = await walk(db.collection('Restaurant').doc(p.to));
    const missing = p.src.filter(({ ref }) => !after.some((d) => d.ref.path === renamePath(ref.path))).length;
    if (missing) ok = false;
    console.log(`check ${p.to}: ${after.length} docs (source ${p.src.length})${missing ? `  <-- ${missing} MISSING, do not deploy; run --rollback` : ''}`);
  }
  console.log(ok ? '\nDone. The old restaurants are untouched. Next: deploy (Docs/ROLLOUT_RENAME.md).' : '\nCopy incomplete.');
  if (!ok) process.exitCode = 1;
}

async function rollback() {
  if (!BACKUP) throw new Error('--rollback needs --backup <file.json> (the file written by --apply).');
  const backup = JSON.parse(fs.readFileSync(BACKUP, 'utf8'));
  if (backup.project !== PROJECT) throw new Error(`Backup is for project ${backup.project}, not ${PROJECT}. Pass --project ${backup.project}.`);
  console.log(`ROLLBACK on project ${PROJECT} from ${BACKUP}`);
  const writer = db.bulkWriter();
  for (const p of backup.pairs) {
    let deleted = 0;
    let restored = 0;
    for (const t of p.targets) {
      if (t.existed) { writer.set(db.doc(t.path), decode(t.before)); restored += 1; }
      else { writer.delete(db.doc(t.path)); deleted += 1; }
    }
    if (!p.aliasExisted) writer.delete(db.collection('restaurantAliases').doc(p.to));
    console.log(`${p.to}: ${deleted} copied docs deleted, ${restored} restored to their earlier state. ${p.from} was never changed.`);
  }
  await writer.close();
  console.log('Rollback done.');
}

(ROLLBACK ? rollback() : dryRunOrApply()).catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
