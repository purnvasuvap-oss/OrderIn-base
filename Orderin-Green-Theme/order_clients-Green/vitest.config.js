import { defineConfig, configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dedicated Vitest config; the app's vite.config.js stays build-only.
export default defineConfig({
  plugins: [react()],
  test: {
    // Tests use a demo- project (never a live one) and this app's restaurant;
    // the apps have no built-in defaults (TODO B2).
    env: {
      VITE_FIREBASE_API_KEY: 'test-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo-orderin.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-orderin',
      VITE_FIREBASE_STORAGE_BUCKET: 'demo-orderin.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
      VITE_FIREBASE_APP_ID: '1:0:web:test',
      VITE_RESTAURANT_ID: 'orderin_restaurant_6',
    },
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    // Emulator-backed rules tests run separately via `npm run test:rules`.
    exclude: [...configDefaults.exclude, 'rules-tests/**'],
    css: false,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reportOnFailure: true,
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.{js,jsx,ts,tsx}"],
      exclude: [
        "src/**/*.test.{js,jsx,ts,tsx}",
        "src/**/__tests__/**",
        "src/test/**",
        "src/main.{jsx,tsx}",
        "src/**/*.d.ts",
      ],
    },
  },
});
