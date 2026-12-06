import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

afterEach(() => {
  cleanup();
});

// The Firebase SDK + Firestore hit the network on import; stub the entry points.
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({ options: { projectId: 'test' } })),
  getApps: vi.fn(() => []),
  getApp: vi.fn(() => ({ options: { projectId: 'test' } })),
}));
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(() => Promise.resolve({ exists: () => false, data: () => ({}) })),
  getDocs: vi.fn(() => Promise.resolve({ docs: [], forEach: () => {} })),
  setDoc: vi.fn(() => Promise.resolve()),
  updateDoc: vi.fn(() => Promise.resolve()),
  addDoc: vi.fn(() => Promise.resolve({ id: 'x' })),
  deleteDoc: vi.fn(() => Promise.resolve()),
  onSnapshot: vi.fn(() => () => {}),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  serverTimestamp: vi.fn(() => ({})),
  Timestamp: { fromDate: (d) => ({ toDate: () => d }), now: () => ({ toDate: () => new Date() }) },
}));

beforeEach(() => {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
  window.alert = vi.fn();
  window.confirm = vi.fn(() => true);
  window.print = vi.fn();
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

// Deterministic dates. The snapshots were recorded with en-GB formatting in
// Asia/Kolkata, and components call toLocale*String() without a locale, so the
// output used to depend on the machine (macOS en-US, Linux CI, Windows en-GB).
// Pin both here so every OS renders the same thing.
process.env.TZ = 'Asia/Kolkata';
for (const method of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
  const original = Date.prototype[method];
  Date.prototype[method] = function (locales, options) {
    const useDefault = locales === undefined || (Array.isArray(locales) && locales.length === 0);
    return original.call(this, useDefault ? 'en-GB' : locales, { timeZone: 'Asia/Kolkata', ...options });
  };
}

// A test that turns on fake timers and then fails would otherwise leave them on
// for the next test, which then hangs (userEvent waits on real timers).
afterEach(() => {
  vi.useRealTimers();
});
