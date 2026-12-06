// Runs rename-restaurant-ids.js against the Firestore emulator.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node --test test/
'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const admin = require('firebase-admin');

const skip = !process.env.FIRESTORE_EMULATOR_HOST && 'needs FIRESTORE_EMULATOR_HOST';
const PROJECT = 'demo-rename';
const OLD = 'orderin_restuarant_6';
const NEW = 'orderin_restaurant_6';
const SCRIPT = path.join(__dirname, '..', 'rename-restaurant-ids.js');
let db;

const run = (...extra) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [SCRIPT, '--project', PROJECT, '--only', '6', ...extra], { encoding: 'utf8', env: process.env }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
};
const exists = async (p) => (await db.doc(p).get()).exists;
const tmp = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-')), name);

before(async () => {
  if (skip) return;
  admin.initializeApp({ projectId: PROJECT });
  db = admin.firestore();
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc(`Restaurant/${OLD}`).set({ name: 'Green', self: OLD });
  await db.doc(`Restaurant/${OLD}/menu/idli`).set({ price: 40, restaurantId: OLD, at: admin.firestore.Timestamp.fromMillis(1000) });
  await db.doc(`Restaurant/${OLD}/razorpayPayments/pay_1`).set({ amount: 100, notes: `rid ${OLD}` });
  await db.doc(`Restaurant/${OLD}/customers/9999/pastOrders/o1`).set({ total: 50, rid: OLD });
  await db.doc('orders/o1').set({ rid: OLD, total: 50, paymentStatus: 'paid' });
});

test('dry run writes nothing and prints counts per subcollection', { skip }, async () => {
  const r = run();
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /DRY RUN/);
  assert.match(r.out, /menu\s+1/);
  assert.match(r.out, /razorpayPayments\s+1\s+\(ledger\/payment: copied word for word\)/);
  assert.match(r.out, /outside Restaurant\/ that mention an old ID: 1/);
  assert.strictEqual(await exists(`Restaurant/${NEW}`), false);
});

test('--apply without a backup is refused and writes nothing', { skip }, async () => {
  const r = run('--apply');
  assert.notStrictEqual(r.code, 0);
  assert.match(r.out, /needs --backup/);
  assert.strictEqual(await exists(`Restaurant/${NEW}`), false);
});

test('apply copies, keeps the old restaurant and payment records as they were, and rolls back', { skip }, async () => {
  const backup = tmp('backup.json');
  const r = run('--apply', '--backup', backup);
  assert.strictEqual(r.code, 0, r.out);

  // Copied, with the ID changed in ordinary records.
  assert.deepStrictEqual((await db.doc(`Restaurant/${NEW}`).get()).data(), { name: 'Green', self: NEW });
  const idli = (await db.doc(`Restaurant/${NEW}/menu/idli`).get()).data();
  assert.strictEqual(idli.restaurantId, NEW);
  assert.strictEqual(idli.at.toMillis(), 1000);
  assert.strictEqual((await db.doc(`Restaurant/${NEW}/customers/9999/pastOrders/o1`).get()).data().rid, NEW);
  // Payment record copied word for word.
  assert.strictEqual((await db.doc(`Restaurant/${NEW}/razorpayPayments/pay_1`).get()).data().notes, `rid ${OLD}`);
  // Old restaurant and top-level records untouched.
  assert.strictEqual((await db.doc(`Restaurant/${OLD}/menu/idli`).get()).data().restaurantId, OLD);
  assert.strictEqual((await db.doc('orders/o1').get()).data().rid, OLD);
  assert.deepStrictEqual((await db.doc(`restaurantAliases/${NEW}`).get()).data().previousIds, [OLD]);

  // The backup holds the full source and the target plan.
  const saved = JSON.parse(fs.readFileSync(backup, 'utf8'));
  assert.strictEqual(saved.pairs[0].source.length, 4);
  assert.strictEqual(saved.pairs[0].targets.every((t) => t.existed === false), true);

  // A second apply refuses to overwrite the backup.
  const again = run('--apply', '--backup', backup);
  assert.notStrictEqual(again.code, 0);
  assert.match(again.out, /already exists/);

  // Rollback removes the copy and the alias, and leaves the old restaurant.
  const rb = run('--rollback', '--backup', backup);
  assert.strictEqual(rb.code, 0, rb.out);
  assert.strictEqual(await exists(`Restaurant/${NEW}`), false);
  assert.strictEqual(await exists(`Restaurant/${NEW}/menu/idli`), false);
  assert.strictEqual(await exists(`restaurantAliases/${NEW}`), false);
  assert.strictEqual(await exists(`Restaurant/${OLD}/razorpayPayments/pay_1`), true);
  assert.strictEqual((await db.doc('orders/o1').get()).data().rid, OLD);
});

test('target with data is skipped unless --merge; merge backs it up and rollback restores it', { skip }, async () => {
  await db.doc(`Restaurant/${NEW}/menu/idli`).set({ price: 99, restaurantId: NEW });
  const skipped = run('--apply', '--backup', tmp('b1.json'));
  assert.match(skipped.out, /SKIPPED: target already has data/);
  assert.strictEqual((await db.doc(`Restaurant/${NEW}/menu/idli`).get()).data().price, 99);

  const backup = tmp('b2.json');
  const merged = run('--apply', '--merge', '--backup', backup);
  assert.strictEqual(merged.code, 0, merged.out);
  assert.strictEqual((await db.doc(`Restaurant/${NEW}/menu/idli`).get()).data().price, 40);

  run('--rollback', '--backup', backup);
  assert.strictEqual((await db.doc(`Restaurant/${NEW}/menu/idli`).get()).data().price, 99);
  assert.strictEqual(await exists(`Restaurant/${NEW}`), false);
});
