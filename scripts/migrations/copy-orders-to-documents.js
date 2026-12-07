#!/usr/bin/env node
/**
 * Step 1 of moving orders out of the customer document.
 *
 * Today every order lives inside Restaurant/{id}/customers/{phone}.pastOrders,
 * one growing array per customer. That document has a 1 MiB limit, every
 * status change rewrites the whole array, and staff screens must read every
 * customer to list today's orders.
 *
 * This script copies each order to its own document:
 *   Restaurant/{id}/orders/{orderId}
 * with the customer's phone and a pointer back to where it came from.
 * CREATE-ONLY: an order document that already exists (written by the server
 * functions, or by an earlier run) is never changed; the server's copy is
 * the newer one. Safe to run more than once. It never changes or deletes
 * pastOrders, so the apps keep working unchanged.
 * --log <file> (required with --apply) lists every document created, so a
 * run can be undone by deleting exactly those.
 *
 * Step 2 (TODO F2, done): staff apps read orders from the new collection
 * and write status changes to both places (shared/staff/orderSource.js);
 * the server writes new orders to both. Run this once with --apply before
 * releasing those staff apps, so older orders show up. pastOrders is still
 * written for the customer apps' order history.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node copy-orders-to-documents.js            # dry run (counts only)
 *   node copy-orders-to-documents.js --apply --log created.json   # writes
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
const LOG = opt('--log', null);

/** A Firestore-safe document ID for an order. */
const orderDocId = (order, phone, index) => {
  const raw = order && order.id != null && String(order.id).trim() ? String(order.id) : `${phone}_${index}`;
  const clean = raw.replace(/[/\s]+/g, '_').replace(/^\.+$/, '_').slice(0, 900);
  return clean || `${phone}_${index}`;
};

async function main() {
  if (APPLY && !LOG) throw new Error('--apply needs --log <file> (the list of created documents, for undo).');
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const restaurants = ONLY ? [db.doc(`Restaurant/${ONLY}`)] : await db.collection('Restaurant').listDocuments();
  const writer = db.bulkWriter();
  const created = [];
  let skipped = 0;
  // An order document that already exists is left alone (create-only).
  writer.onWriteError((err) => {
    if (err.code === 6) { skipped += 1; return false; } // ALREADY_EXISTS
    return err.failedAttempts < 3;
  });
  writer.onWriteResult((ref) => { created.push(ref.path); });
  let total = 0;
  for (const r of restaurants) {
    const customers = await r.collection('customers').get();
    let count = 0;
    const seen = new Map();
    const existing = new Set((await r.collection('orders').listDocuments()).map((d) => d.id));
    let already = 0;
    for (const c of customers.docs) {
      const orders = c.get('pastOrders');
      if (!Array.isArray(orders)) continue;
      orders.forEach((order, index) => {
        if (!order || typeof order !== 'object') return;
        let id = orderDocId(order, c.id, index);
        // Two different orders with the same id (old data): keep both.
        const n = seen.get(id) || 0;
        seen.set(id, n + 1);
        if (n > 0) id = `${id}__${n}`;
        if (existing.has(id)) { already += 1; return; }
        count += 1;
        if (APPLY) {
          writer.create(
            r.collection('orders').doc(id),
            {
              ...order,
              phoneNumber: order.phoneNumber || c.id,
              customerPath: c.ref.path,
              source: order.source || (order.isManualOrder ? 'staff' : 'customer'),
              migratedFrom: { collection: 'customers', phone: c.id, index },
              migratedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
          ).catch(() => {}); // reported through onWriteError
        }
      });
    }
    total += count;
    console.log(`${r.id}: ${count} order(s) ${APPLY ? 'sent' : 'to copy'}, ${already} already have a document (left alone)`);
  }
  await writer.close();
  if (APPLY) {
    require('fs').writeFileSync(LOG, JSON.stringify({ project: PROJECT, at: new Date().toISOString(), created }, null, 1));
    console.log(`\n${created.length} order document(s) created (listed in ${LOG}); ${skipped} skipped because they appeared meanwhile.`);
  } else {
    console.log(`\n${total} order(s) would be copied.`);
  }
  console.log('pastOrders arrays were not changed.');
  if (!APPLY) console.log('Dry run only. Add --apply to write.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
