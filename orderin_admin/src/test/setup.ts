import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// RTL unmounts between tests so DOM + snapshots stay isolated.
afterEach(() => {
  cleanup();
});

// jsdom does not implement matchMedia; some libs (recharts, responsive hooks) read it.
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

// jsdom lacks ResizeObserver; recharts' ResponsiveContainer needs it.
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// Deterministic dates. The snapshots were recorded with en-GB formatting in
// Asia/Kolkata, and components call toLocale*String() without a locale, so the
// output used to depend on the machine (macOS en-US, Linux CI, Windows en-GB).
// Pin both here so every OS renders the same thing.
process.env.TZ = 'Asia/Kolkata';
type LocaleMethod = 'toLocaleString' | 'toLocaleDateString' | 'toLocaleTimeString';
for (const method of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as LocaleMethod[]) {
  const original = Date.prototype[method];
  Date.prototype[method] = function (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
    const useDefault = locales === undefined || (Array.isArray(locales) && locales.length === 0);
    return original.call(this, useDefault ? 'en-GB' : locales, { timeZone: 'Asia/Kolkata', ...options });
  };
}

// A test that turns on fake timers and then fails would otherwise leave them on
// for the next test, which then hangs (userEvent waits on real timers).
afterEach(() => {
  vi.useRealTimers();
});
