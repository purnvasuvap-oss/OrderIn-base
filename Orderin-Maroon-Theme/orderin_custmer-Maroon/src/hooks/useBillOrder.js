// GENERATED from shared/customer/useBillOrder.js by scripts/sync-shared.js. Do not edit this copy.

// { order, loading } for /bill. Source: shared/customer/useBillOrder.js.
import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { APP_RESTAURANT_ID } from '../config/appRestaurant';
import { billOrderId, findBillOrder } from '../utils/billOrder';

const read = async (path) => {
  const snap = await getDoc(doc(db, ...path));
  return snap.exists() ? snap.data() : null;
};

export function useBillOrder(orderHistory) {
  const [state, setState] = useState({ order: null, loading: true });
  useEffect(() => {
    let alive = true;
    let phone = null;
    try {
      phone = JSON.parse(localStorage.getItem('user') || 'null')?.phone || null;
    } catch {
      phone = null;
    }
    findBillOrder({ read, rid: APP_RESTAURANT_ID, phone, orderId: billOrderId(), orderHistory })
      .then((order) => { if (alive) setState({ order: order || null, loading: false }); })
      .catch(() => { if (alive) setState({ order: null, loading: false }); });
    return () => { alive = false; };
  }, [orderHistory]);
  return state;
}
