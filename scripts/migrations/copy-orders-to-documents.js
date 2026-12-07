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
 * with the customer's phone and a pointer back to where it came from. It is
 * safe to run more than once (same order -> same document, merged), and it
 * never changes or deletes pastOrders, so the apps keep working unchanged.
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
 *   node copy-orders-to-documents.js --apply    # writes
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

/** A Firestore-safe document ID for an order. */
const orderDocId = (order, phone, index) => {
  const raw = order && order.id != null && String(order.id).trim() ? String(order.id) : `${phone}_${index}`;
  const clean = raw.replace(/[/\s]+/g, '_').replace(/^\.+$/, '_').slice(0, 900);
  return clean || `${phone}_${index}`;
};

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const restaurants = ONLY ? [db.doc(`Restaurant/${ONLY}`)] : await db.collection('Restaurant').listDocuments();
  const writer = db.bulkWriter();
  let total = 0;
  for (const r of restaurants) {
    const customers = await r.collection('customers').get();
    let count = 0;
    const seen = new Map();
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
        count += 1;
        if (APPLY) {
          writer.set(
            r.collection('orders').doc(id),
            {
              ...order,
              phoneNumber: order.phoneNumber || c.id,
              customerPath: c.ref.path,
              source: order.source || (order.isManualOrder ? 'staff' : 'customer'),
              migratedFrom: { collection: 'customers', phone: c.id, index },
              migratedAt: admin.firestore.FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
      });
    }
    total += count;
    console.log(`${r.id}: ${count} order(s) ${APPLY ? 'copied' : 'to copy'}`);
  }
  await writer.close();
  console.log(`\n${total} order(s) ${APPLY ? 'copied' : 'would be copied'}. pastOrders arrays were not changed.`);
  if (!APPLY) console.log('Dry run only. Add --apply to write.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
