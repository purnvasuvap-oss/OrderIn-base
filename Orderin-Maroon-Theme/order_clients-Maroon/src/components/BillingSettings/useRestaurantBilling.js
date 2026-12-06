// GENERATED from shared/staff/useRestaurantBilling.js by scripts/sync-shared.js. Do not edit this copy.

// The restaurant's billing settings, live, for staff screens.
// Source: shared/staff/useRestaurantBilling.js (synced into each staff app).
import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase';
import { APP_RESTAURANT_ID as RESTAURANT_ID } from '../../config/appRestaurant';
import { computeBill, normalizeBillingConfig, DEFAULT_BILLING_CONFIG } from '../../utils/billingEngine';

export default function useRestaurantBilling(restaurantId = RESTAURANT_ID) {
  const [config, setConfig] = useState(() => normalizeBillingConfig(DEFAULT_BILLING_CONFIG));
  useEffect(() => {
    let unsub = () => {};
    try {
      unsub = onSnapshot(
        doc(db, 'Restaurant', restaurantId, 'settings', 'billing'),
        (snap) => setConfig(normalizeBillingConfig(snap.exists() ? snap.data() : DEFAULT_BILLING_CONFIG)),
        () => {},
      );
    } catch {
      // keep defaults
    }
    return () => unsub();
  }, [restaurantId]);
  return config;
}

/**
 * Bill for an order staff place themselves: restaurant charges, taxes and the
 * platform charge (every order pays it, TODO B4, unless an admin turned it off
 * for staff orders).
 */
export const staffBill = (items, config, paymentMethod = null) =>
  computeBill(items, config, { source: 'staff', paymentMethod });
