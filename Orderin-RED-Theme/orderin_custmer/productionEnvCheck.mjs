// GENERATED from shared/build/productionEnvCheck.mjs by scripts/sync-shared.js. Do not edit this copy.

/**
 * Vite plugin: a production build stops with a clear message when a setting
 * it must have is missing, instead of shipping an app that quietly does the
 * wrong thing.
 *
 *   orderApi  (customer apps, TODO A7): VITE_ORDER_API must be "server", so
 *             orders, bills and "paid" are decided by order-functions. The
 *             old in-browser order flow is for local development only.
 *             Escape hatch for an emergency rebuild of the old flow:
 *             VITE_ALLOW_BROWSER_ORDERS=true.
 *
 * Development (`vite`, `vite build --mode development`) and tests are not
 * affected.
 */
import { loadEnv } from 'vite';

export function productionEnvCheck({ orderApi = false } = {}) {
  return {
    name: 'orderin-production-env-check',
    config(_config, { mode }) {
      if (mode !== 'production') return;
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...pickVite(process.env) };
      const problems = [];
      if (orderApi && String(env.VITE_ORDER_API || '').trim().toLowerCase() !== 'server'
        && String(env.VITE_ALLOW_BROWSER_ORDERS || '').trim().toLowerCase() !== 'true') {
        problems.push('VITE_ORDER_API=server (orders and payments must be decided by order-functions; see docs/ROLLOUT_PAYMENTS.md)');
      }
      if (problems.length) {
        throw new Error(`Production build stopped. Set in .env.production (or the build environment):\n  - ${problems.join('\n  - ')}`);
      }
    },
  };
}

const pickVite = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('VITE_')));
