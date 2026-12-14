// GENERATED from shared/customer/billOrder.js by scripts/sync-shared.js. Do not edit this copy.

// Which order /bill shows. Source: shared/customer/billOrder.js.
// The bill used to read only the browser's order history, which the
// confirm-first flow (Green, Maroon) never fills, so it said "Receipt Not
// Available". The order now comes from the cloud first.
import { parseOrderTimestamp } from './orderDateTime';

const looksLikeOrder = (o) => Boolean(o) && typeof o === 'object' && Array.isArray(o.items);
const isPaid = (o) => ['paid', 'manual'].includes(String(o?.paymentStatus || '').toLowerCase());

/** The order the diner just paid for, as the payment pages left it. */
export function billOrderId() {
  try {
    return sessionStorage.getItem('pendingOrderId')
      || localStorage.getItem('orderin_countercode_orderId')
      || localStorage.getItem('orderin_orderId')
      || null;
  } catch {
    return null;
  }
}

/** From the diner's pastOrders: that order, else their most recent paid one. */
export function pickBillOrder(pastOrders, orderId) {
  const list = (Array.isArray(pastOrders) ? pastOrders : []).filter(looksLikeOrder);
  if (orderId) {
    const hit = list.find((o) => String(o.id) === String(orderId));
    if (hit) return hit;
  }
  return list.filter(isPaid).sort((a, b) => parseOrderTimestamp(b) - parseOrderTimestamp(a))[0] || null;
}

/** Offline fallback: the browser's own order history. */
export function localBillOrder(orderHistory, orderId) {
  let history = Array.isArray(orderHistory) ? orderHistory.filter(looksLikeOrder) : [];
  if (!history.length) {
    try {
      const stored = JSON.parse(localStorage.getItem('orderHistory') || '[]');
      history = Array.isArray(stored) ? stored.filter(looksLikeOrder) : [];
    } catch {
      history = [];
    }
  }
  if (!history.length) return null;
  return (orderId && history.find((o) => String(o.id) === String(orderId))) || history[history.length - 1];
}

/**
 * Finds the bill's order: the order record itself (when its id is known and
 * it is this diner's), then the diner's pastOrders, then local history.
 * `read(path)` returns the document's data or null.
 */
export async function findBillOrder({ read, rid, phone, orderId, orderHistory }) {
  if (phone && rid) {
    try {
      if (orderId) {
        const order = await read(['Restaurant', rid, 'orders', String(orderId)]);
        if (looksLikeOrder(order) && (!order.phone || order.phone === phone)) return { id: String(orderId), ...order };
      }
      const customer = await read(['Restaurant', rid, 'customers', phone]);
      const found = pickBillOrder(customer?.pastOrders, orderId);
      if (found) return found;
    } catch (e) {
      console.warn('Bill: cloud order lookup failed', e);
    }
  }
  return localBillOrder(orderHistory, orderId);
}
