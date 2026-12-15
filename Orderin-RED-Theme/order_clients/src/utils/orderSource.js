// GENERATED from shared/staff/orderSource.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Where staff screens read orders (TODO F2): Restaurant/{id}/orders, one
 * document per order, instead of every customer's pastOrders array.
 * Source: shared/staff/orderSource.js (synced into each staff app's utils).
 *
 * The screens were written for the customers collection, so the orders are
 * handed over grouped per phone in the same shape
 * ({ docs: [{ id: phone, data: () => ({ names, pastOrders }) }] }) and the
 * screens' own code stays as it was.
 *
 * Writes (status, accept, reject) go to the order document AND to the
 * diner's copy in pastOrders, which the customer apps still show.
 *
 * Orders that exist only in pastOrders (placed before the copy) are not
 * read: run scripts/migrations/copy-orders-to-documents.js --apply before
 * releasing this (Docs/handover/04-deploy.md).
 */
import { collection, doc, getDoc, getDocs, onSnapshot, runTransaction } from "firebase/firestore";

/** The diner's phone on an order document, whichever writer saved it. */
export const phoneOfOrder = (o = {}) =>
  String(o.phone || o.phoneNumber || o.customerPhone || o.migratedFrom?.phone || o.customer?.phone || "").trim();

/** Names saved on the order itself (server orders, staff orders). */
const namesOnOrder = (o = {}) => {
  if (Array.isArray(o.customerNames) && o.customerNames.length) return o.customerNames.map(String);
  const one = o.customerName || o.username || o.customer?.name;
  return one ? [String(one)] : [];
};

const WALK_IN = "walk-in";

/**
 * Groups order documents per phone, shaped like a customers snapshot.
 * @param orderDocs  [{ id, data() }] from the orders collection
 * @param namesByPhone  Map phone -> names (from customer records), optional
 */
export const groupOrdersByCustomer = (orderDocs, namesByPhone = new Map()) => {
  const groups = new Map();
  for (const d of orderDocs || []) {
    const data = typeof d.data === "function" ? d.data() : d;
    if (!data || typeof data !== "object") continue;
    const phone = phoneOfOrder(data) || WALK_IN;
    if (!groups.has(phone)) groups.set(phone, { names: [], pastOrders: [] });
    const g = groups.get(phone);
    // The document ID is the order's ID (the same for server orders).
    g.pastOrders.push({ ...data, id: d.id ?? data.id, orderDocId: d.id ?? data.id });
    for (const n of namesOnOrder(data)) if (!g.names.includes(n)) g.names.push(n);
  }
  const docs = [...groups.entries()].map(([phone, g]) => {
    const names = g.names.length ? g.names : (namesByPhone.get(phone) || []);
    const value = { names, pastOrders: g.pastOrders };
    return { id: phone, exists: () => true, data: () => value };
  });
  return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn) => docs.forEach(fn) };
};

// Diner names for older orders that don't carry them: read once per phone.
const nameCache = new Map();
const missingNamePhones = (orderDocs) => {
  const phones = new Set();
  for (const d of orderDocs) {
    const data = d.data();
    const phone = phoneOfOrder(data);
    if (phone && !namesOnOrder(data).length && !nameCache.has(phone)) phones.add(phone);
  }
  return [...phones];
};
const loadNames = async (restaurantRef, phones) => {
  await Promise.all(phones.map(async (phone) => {
    nameCache.set(phone, []);
    try {
      const snap = await getDoc(doc(restaurantRef, "customers", phone));
      const names = snap.exists() && Array.isArray(snap.data().names) ? snap.data().names : [];
      nameCache.set(phone, names);
    } catch {
      // No name is fine: the screen shows the phone.
    }
  }));
};

/** One read of all orders, grouped per phone. restaurantRef = Restaurant/{id}. */
export async function getOrdersByCustomer(restaurantRef) {
  const snap = await getDocs(collection(restaurantRef, "orders"));
  await loadNames(restaurantRef, missingNamePhones(snap.docs));
  return groupOrdersByCustomer(snap.docs, nameCache);
}

/** Live orders, grouped per phone. Returns the unsubscribe function. */
export function onOrdersByCustomer(restaurantRef, next, error) {
  let live = true;
  const stop = onSnapshot(collection(restaurantRef, "orders"), (snap) => {
    next(groupOrdersByCustomer(snap.docs, nameCache));
    const missing = missingNamePhones(snap.docs);
    if (missing.length) {
      loadNames(restaurantRef, missing).then(() => { if (live) next(groupOrdersByCustomer(snap.docs, nameCache)); });
    }
  }, error);
  return () => { live = false; stop(); };
}

/** Fields whose value differs between two versions of an order. */
export const changedFields = (before, after) => {
  const out = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(after[k]) !== JSON.stringify(before[k])) out[k] = after[k];
  }
  return out;
};

/**
 * Changes one order in a transaction: the order document and the diner's
 * copy in pastOrders. `mutate(order)` edits the order in place (as before).
 * Returns the changed order. Throws if the order can't be found.
 */
export async function mutateOrder(db, restaurantId, phoneNumber, orderIdOrIndex, mutate) {
  const id = String(orderIdOrIndex ?? "");
  const phone = phoneNumber && phoneNumber !== WALK_IN ? String(phoneNumber) : "";
  const orderRef = id && !id.includes("/") ? doc(db, "Restaurant", restaurantId, "orders", id) : null;
  const customerRef = phone ? doc(db, "Restaurant", restaurantId, "customers", phone) : null;

  let result = null;
  await runTransaction(db, async (tx) => {
    const [orderSnap, customerSnap] = await Promise.all([
      orderRef ? tx.get(orderRef) : null,
      customerRef ? tx.get(customerRef) : null,
    ]);
    const stored = orderSnap?.exists() ? orderSnap.data() : null;
    const past = customerSnap?.exists() && Array.isArray(customerSnap.data().pastOrders) ? [...customerSnap.data().pastOrders] : [];
    let index = past.findIndex((o) => String(o?.id) === id || (stored && stored.id != null && String(o?.id) === String(stored.id)));
    const migrated = stored?.migratedFrom?.index;
    if (index === -1 && Number.isInteger(migrated) && past[migrated]) index = migrated;
    if (index === -1 && !stored) {
      const asIndex = Number(orderIdOrIndex);
      index = Number.isInteger(asIndex) && asIndex >= 0 && asIndex < past.length ? asIndex : -1;
    }
    const base = stored || past[index];
    if (!base) throw new Error(`Order not found: ${orderIdOrIndex}`);

    const next = { ...base };
    mutate(next);
    const fields = changedFields(base, next);
    if (stored) {
      tx.set(orderRef, fields, { merge: true });
    } else if (orderRef) {
      // Only in pastOrders so far: give it its own document now.
      tx.set(orderRef, { ...next, id: next.id ?? id, phone: phone || null, source: next.source || (next.isManualOrder ? "staff" : "customer") });
    }
    if (index >= 0) {
      past[index] = { ...past[index], ...fields };
      tx.update(customerRef, { pastOrders: past });
    }
    result = next;
  });
  return result;
}

/** Restaurant/{id} as a document reference. */
export const restaurantRefFor = (db, restaurantId) => doc(db, "Restaurant", restaurantId);
