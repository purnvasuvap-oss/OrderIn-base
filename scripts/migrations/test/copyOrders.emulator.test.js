'use strict';
/** copy-orders-to-documents.js against the Firestore emulator: create-only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const PROJECT = 'demo-orderin-copy';
const RID = 'copy_test_r1';

test('copies only orders without a document, never changes the server\'s copy, logs what it made', { skip }, async () => {
  const admin = require('firebase-admin');
  const app = admin.initializeApp({ projectId: PROJECT }, 'copy-test');
  const db = app.firestore();
  const r = db.doc(`Restaurant/${RID}`);
  await r.set({ name: 'R' });
  await r.collection('customers').doc('+919800000001').set({ pastOrders: [
    { id: 'ORD-SERVER', paymentStatus: 'unpaid', total: 1 },
    { id: 'ORD-OLD', paymentStatus: 'paid', total: 50 },
  ] });
  await r.collection('orders').doc('ORD-SERVER').set({ placedBy: 'server', paymentStatus: 'paid', total: 105, source: 'server' });

  const script = path.join(__dirname, '..', 'copy-orders-to-documents.js');
  const run = (...a) => execFileSync(process.execPath, [script, '--project', PROJECT, '--restaurant', RID, ...a], { env: process.env, encoding: 'utf8' });
  assert.match(run(), /1 order\(s\) to copy, 1 already have a document/);
  assert.equal((await r.collection('orders').doc('ORD-OLD').get()).exists, false); // dry run wrote nothing
  assert.throws(() => run('--apply'), /--log/);

  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'copy-')), 'created.json');
  run('--apply', '--log', log);
  const server = (await r.collection('orders').doc('ORD-SERVER').get()).data();
  assert.deepEqual(server, { placedBy: 'server', paymentStatus: 'paid', total: 105, source: 'server' });
  const copied = (await r.collection('orders').doc('ORD-OLD').get()).data();
  assert.equal(copied.total, 50);
  assert.equal(copied.phoneNumber, '+919800000001');
  assert.deepEqual(JSON.parse(fs.readFileSync(log, 'utf8')).created, [`Restaurant/${RID}/orders/ORD-OLD`]);
  // Again: nothing left to copy.
  assert.match(run(), /0 order\(s\) to copy, 2 already have a document/);
  await db.recursiveDelete(r);
  await app.delete();
});
