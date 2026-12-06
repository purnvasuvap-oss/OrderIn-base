import { useEffect, useState } from 'react';
import { getBillingConfig, loadBillingConfig, subscribeBillingConfig } from '../utils/billing';

/** Re-renders the page when the restaurant's billing settings arrive. */
export default function useBillingConfig() {
  const [config, setConfig] = useState(getBillingConfig());
  useEffect(() => {
    const off = subscribeBillingConfig(setConfig);
    loadBillingConfig().then(setConfig);
    return off;
  }, []);
  return config;
}
