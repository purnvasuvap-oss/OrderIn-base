// Types for productionEnvCheck.mjs (used by the TypeScript admin app's vite.config.ts).
import type { Plugin } from 'vite';
export interface ProductionEnvOptions { orderApi?: boolean; firebase?: boolean; restaurant?: boolean }
export function missingProductionEnv(env: Record<string, string | undefined>, options?: ProductionEnvOptions): string[];
export function productionEnvCheck(options?: ProductionEnvOptions): Plugin;
