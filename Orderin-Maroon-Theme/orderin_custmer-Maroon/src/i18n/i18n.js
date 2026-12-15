// GENERATED from shared/customer/i18n/i18n.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Diner languages (TODO F5): English, Telugu, Hindi, Tamil, Malayalam,
 * German and Arabic (right to left: the page direction switches too).
 * Source: shared/customer/i18n/ (synced into each customer app's src/i18n).
 *
 * A small built-in library, no extra dependency: t("key", { vars }) with
 * English as the fallback for any missing key. The choice is kept in
 * localStorage (orderin_lang); the first visit follows the phone's language.
 * Components that call useT() re-render when the language changes.
 * Code outside React (error messages) calls t() directly.
 */
import { useSyncExternalStore } from "react";
import en from "./locales/en.js";
import te from "./locales/te.js";
import hi from "./locales/hi.js";
import ta from "./locales/ta.js";
import ml from "./locales/ml.js";
import de from "./locales/de.js";
import ar from "./locales/ar.js";

export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "te", name: "తెలుగు" },
  { code: "hi", name: "हिन्दी" },
  { code: "ta", name: "தமிழ்" },
  { code: "ml", name: "മലയാളം" },
  { code: "de", name: "Deutsch" },
  { code: "ar", name: "العربية", dir: "rtl" },
];
const DICTS = { en, te, hi, ta, ml, de, ar };
const KEY = "orderin_lang";
const listeners = new Set();

const supported = (code) => (code && DICTS[code] ? code : null);

export function detectLanguage() {
  try {
    const saved = supported(localStorage.getItem(KEY));
    if (saved) return saved;
  } catch { /* storage blocked */ }
  const prefs = typeof navigator !== "undefined" ? (navigator.languages || [navigator.language]) : [];
  for (const p of prefs) {
    const code = supported(String(p || "").slice(0, 2).toLowerCase());
    if (code) return code;
  }
  return "en";
}

let current = detectLanguage();

export const getLanguage = () => current;

/** "rtl" for Arabic, otherwise "ltr". */
export const directionOf = (code) => (LANGUAGES.find((l) => l.code === code)?.dir || "ltr");

const applyToPage = (code) => {
  if (typeof document === "undefined") return;
  document.documentElement.lang = code;
  document.documentElement.dir = directionOf(code);
};

export function setLanguage(code) {
  const next = supported(code) || "en";
  try { localStorage.setItem(KEY, next); } catch { /* storage blocked */ }
  applyToPage(next);
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** The text for a key in the current language; {name} placeholders filled from vars. */
export function t(key, vars) {
  const text = DICTS[current]?.[key] ?? en[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name) => (vars[name] != null ? String(vars[name]) : m));
}

/** React hook: { t, lang, setLanguage }; re-renders on a language change. */
export function useT() {
  const lang = useSyncExternalStore(subscribe, getLanguage, () => "en");
  return { t, lang, setLanguage };
}

applyToPage(current);
