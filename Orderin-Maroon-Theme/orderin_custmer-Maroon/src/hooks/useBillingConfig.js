// GENERATED from shared/customer/useBillingConfig.js by scripts/sync-shared.js. Do not edit this copy.

import { useEffect, useState } from 'react';
import { getBillingConfig, isBillingConfigLoaded, loadBillingConfig, subscribeBillingConfig } from '../utils/billing';

/**
 * The restaurant's billing settings, and whether they are known yet.
 * Re-renders the page when they arrive. While `loaded` is false, show
 * "Calculating…" instead of a total that would jump when GST arrives.
 * (source: shared/customer/useBillingConfig.js; run scripts/sync-shared.js)
 */
export default function useBillingConfig() {
  const [state, setState] = useState(() => ({ config: getBillingConfig(), loaded: isBillingConfigLoaded() }));
  useEffect(() => {
    const update = (config) => setState({ config, loaded: isBillingConfigLoaded() });
    const off = subscribeBillingConfig(update);
    loadBillingConfig().then(update);
    return off;
  }, []);
  return state;
}
