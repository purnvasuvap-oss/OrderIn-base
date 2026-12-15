import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { productionEnvCheck } from './productionEnvCheck.mjs'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [productionEnvCheck({ orderApi: true, firebase: true, restaurant: true }), react()],
  esbuild: {
    // Production builds drop debug logging but keep console.warn/error so real
    // problems still show up in the browser console.
    pure: mode === 'production' ? ['console.log', 'console.info', 'console.debug', 'console.trace'] : [],
    drop: mode === 'production' ? ['debugger'] : [],
    loader: 'jsx',
    include: /src\/.*\.(js|jsx)$/,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('firebase')) return 'firebase';
            if (id.includes('react')) return 'react';
            if (id.includes('lucide-react')) return 'lucide';
            if (id.match(/(jspdf|html2pdf)/)) return 'pdf';
            return 'vendor';
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
}))
