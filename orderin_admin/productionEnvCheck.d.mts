// GENERATED from shared/build/productionEnvCheck.d.mts by scripts/sync-shared.js. Do not edit this copy.

// Types for productionEnvCheck.mjs (used by the TypeScript admin app's vite.config.ts).
import type { Plugin } from 'vite';
export interface ProductionEnvOptions { orderApi?: boolean; firebase?: boolean; restaurant?: boolean }
export function missingProductionEnv(env: Record<string, string | undefined>, options?: ProductionEnvOptions): string[];
export function productionEnvCheck(options?: ProductionEnvOptions): Plugin;
