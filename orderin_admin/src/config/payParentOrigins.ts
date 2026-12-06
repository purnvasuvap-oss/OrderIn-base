/**
 * Which pages may embed the /pay page and receive its result (brief C2).
 *
 * The /pay page tells its parent window about the payment with postMessage.
 * Posting to '*' would hand payment details to any site that frames /pay, so
 * we post only to the parent's exact origin, and only when it is on this list.
 *
 * Override with VITE_ALLOWED_PARENT_ORIGINS (comma-separated origins, e.g.
 * "https://order.example.com,https://menu.example.com") for a new deployment
 * or a custom domain. The defaults are the seven OrderIn customer sites.
 */

const DEFAULT_CUSTOMER_SITES = [
  'orderin-customer-1', // Black
  'orderin-customers', // Red
  'orderin-dessert-customer',
  'orderin-green-customer',
  'orderin-maroon-customer',
  'orderin-stadium-customer',
  'orderin-olive-cstmr',
];

const DEFAULT_ORIGINS = DEFAULT_CUSTOMER_SITES.flatMap((site) => [
  `https://${site}.web.app`,
  `https://${site}.firebaseapp.com`,
]);

const normalise = (origin: string) => origin.trim().replace(/\/+$/, '').toLowerCase();

export const getAllowedParentOrigins = (): string[] => {
  const fromEnv = (import.meta.env.VITE_ALLOWED_PARENT_ORIGINS as string | undefined) || '';
  const list = fromEnv.split(',').map(normalise).filter(Boolean);
  return list.length ? list : DEFAULT_ORIGINS;
};

const isLocalDevOrigin = (origin: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

export const isAllowedParentOrigin = (origin: string): boolean => {
  const o = normalise(origin);
  if (import.meta.env.DEV && isLocalDevOrigin(o)) return true;
  return getAllowedParentOrigins().includes(o);
};

/**
 * The embedding page's origin if it is allowed, otherwise null.
 * Chrome and Safari expose ancestorOrigins; Firefox falls back to the referrer,
 * which browsers send as the origin by default for cross-origin iframes.
 */
export const resolveParentOrigin = (): string | null => {
  if (window.parent === window) return null;
  let candidate: string | undefined = window.location.ancestorOrigins?.[0];
  if (!candidate && document.referrer) {
    try {
      candidate = new URL(document.referrer).origin;
    } catch {
      candidate = undefined;
    }
  }
  if (!candidate || candidate === 'null') return null;
  return isAllowedParentOrigin(candidate) ? candidate : null;
};
