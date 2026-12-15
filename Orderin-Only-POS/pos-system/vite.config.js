import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import os from 'node:os'

// cacheDir is moved outside the OneDrive-synced project folder: OneDrive's
// file locking during sync intermittently breaks Vite's deps-cache rename,
// leaving the optimizer stuck re-bundling on every request (perpetual 504s).
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  esbuild: {
    // Production builds drop debug logging but keep console.warn/error so real
    // problems still show up in the browser console.
    pure: mode === 'production' ? ['console.log', 'console.info', 'console.debug', 'console.trace'] : [],
    drop: mode === 'production' ? ['debugger'] : [],
  },
  cacheDir: path.join(os.tmpdir(), 'vite-cache', 'pos-system'),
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
