import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { productionEnvCheck } from './productionEnvCheck.mjs'
import path from 'node:path'
import os from 'node:os'
import basicSsl from '@vitejs/plugin-basic-ssl'

// cacheDir is moved outside the OneDrive-synced project folder: OneDrive's
// file locking during sync intermittently breaks Vite's deps-cache rename,
// leaving the optimizer stuck re-bundling on every request (perpetual 404s
// for hashed dep URLs like react-dom_client.js).
//
// `npm run dev:https` serves over HTTPS on the LAN with a self-signed cert:
// phones only allow camera + geolocation (QR attendance) on secure origins.
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [productionEnvCheck({ firebase: true, restaurant: true }), react(), ...(mode === 'https' ? [basicSsl()] : [])],
  esbuild: {
    // Production builds drop debug logging but keep console.warn/error so real
    // problems still show up in the browser console.
    pure: mode === 'production' ? ['console.log', 'console.info', 'console.debug', 'console.trace'] : [],
    drop: mode === 'production' ? ['debugger'] : [],
    loader: 'jsx',
    include: /src\/.*\.[jt]sx?$/,
  },
  cacheDir: path.join(os.tmpdir(), 'vite-cache', 'order_clients-Green'),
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
