import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { productionEnvCheck } from './productionEnvCheck.mjs'
import path from 'node:path'
import os from 'node:os'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [productionEnvCheck({ firebase: true, restaurant: true }), react()],
  esbuild: {
    // Production builds drop debug logging but keep console.warn/error so real
    // problems still show up in the browser console.
    pure: mode === 'production' ? ['console.log', 'console.info', 'console.debug', 'console.trace'] : [],
    drop: mode === 'production' ? ['debugger'] : [],
    loader: 'jsx',
    include: /src\/.*\.[jt]sx?$/,
  },
  // This project lives under OneDrive, whose background sync locks files
  // mid-write and collides with Vite renaming its dep-cache temp folder
  // (EPERM on node_modules/.vite/deps). Keeping the cache outside the
  // synced tree avoids the race entirely.
  cacheDir: path.join(os.tmpdir(), 'vite-cache', 'order_clients-Dessert'),
  build: {
    rollupOptions: {
      output: {
        // Libraries change less often than app code; separate files cache better.
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('firebase')) return 'firebase';
            if (id.match(/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/)) return 'react';
            if (id.match(/(jspdf|html2pdf|html2canvas)/)) return 'pdf';
            if (id.match(/(recharts|d3-|chart\.js)/)) return 'charts';
            return 'vendor';
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
}))
