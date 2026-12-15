// GENERATED from shared/customer/serviceRequests.js by scripts/sync-shared.js. Do not edit this copy.

// Call-waiter / ask-for-bill requests from a table.
// Source: shared/customer/serviceRequests.js (synced into customer apps).
//
// Restaurant/{id}/serviceRequests/{table}_{type}: one open request per table
// and type, so tapping twice doesn't send two. Staff mark it done.
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';

export const REQUEST_TYPES = {
  waiter: 'Call waiter',
  bill: 'Ask for the bill',
  water: 'Water please',
};

export const requestDocId = (table, type) => `${String(table).replace(/[^A-Za-z0-9_-]/g, '') || 'unknown'}_${type}`;

export async function sendServiceRequest(db, restaurantId, { table, type, phone = null, note = '' }) {
  if (!REQUEST_TYPES[type]) throw new Error(`Unknown request type: ${type}`);
  if (!table) throw new Error('No table number');
  const ref = doc(db, 'Restaurant', restaurantId, 'serviceRequests', requestDocId(table, type));
  await setDoc(ref, {
    table: String(table),
    type,
    label: REQUEST_TYPES[type],
    phone: phone || null,
    note: String(note || '').slice(0, 140),
    status: 'open',
    createdAt: serverTimestamp(),
  });
  return ref.id;
}
