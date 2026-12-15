// GENERATED from shared/customer/brand/brand.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * White-label settings for the diner apps (TODO F9).
 * Source: shared/customer/brand/ (synced into each diner app's src/brand).
 *
 * The OrderIn admin sets Restaurant/{id}.branding:
 *   { displayName, logoUrl, theme, colors: { background, surface, accent, accentDark, text },
 *     currency, locale, timeZone }
 * Each app applies it at start: page title, favicon, the --or-* colour
 * variables, and the name printed on bills. Nothing set: the app looks as
 * it does today.
 *
 * Themes are configuration: THEMES holds each app's palette; `theme` picks
 * one and `colors` overrides single colours.
 */
import { useEffect, useState } from "react";

export const THEMES = {
  maroon: { background: "#3F0B11", surface: "#261013", accent: "#F2BB46", accentDark: "#B5823F", text: "#F5DFBB" },
  green: { background: "#132019", surface: "#043927", accent: "#D4AF37", accentDark: "#A3B899", text: "#F4F6F4" },
  stadium: { background: "#3F0B11", surface: "#261013", accent: "#F2BB46", accentDark: "#B5823F", text: "#F5DFBB" },
  black: { background: "#0B0B0B", surface: "#1A1A1A", accent: "#F5C518", accentDark: "#B8930F", text: "#F5F5F5" },
  red: { background: "#FFF5F5", surface: "#FFFFFF", accent: "#D32F2F", accentDark: "#9A0007", text: "#1F1F1F" },
  olive: { background: "#F6F7EF", surface: "#FFFFFF", accent: "#6B8E23", accentDark: "#4B6319", text: "#1F2A12" },
  dessert: { background: "#FFF8F0", surface: "#FFFFFF", accent: "#E07A9A", accentDark: "#B14E6D", text: "#3B2A2A" },
};

const COLOR_KEYS = ["background", "surface", "accent", "accentDark", "text"];
const CSS_VAR = { background: "--or-background", surface: "--or-surface", accent: "--or-accent", accentDark: "--or-accent-dark", text: "--or-text" };
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const text = (v, max) => String(v ?? "").trim().slice(0, max);
const validZone = (z) => {
  try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; }
};
// A real ISO 4217 code (Intl formats any 3 letters, so check the list too).
const KNOWN_CURRENCIES = typeof Intl.supportedValuesOf === "function" ? new Set(Intl.supportedValuesOf("currency")) : null;
const validCurrency = (c) => /^[A-Z]{3}$/.test(c) && (!KNOWN_CURRENCIES || KNOWN_CURRENCIES.has(c));

/** Cleans stored branding; unknown or broken values are dropped. */
export function normalizeBranding(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const theme = THEMES[r.theme] ? r.theme : null;
  const colors = {};
  for (const k of COLOR_KEYS) {
    const own = r.colors && typeof r.colors === "object" ? r.colors[k] : null;
    if (typeof own === "string" && HEX_RE.test(own.trim())) colors[k] = own.trim();
    else if (theme) colors[k] = THEMES[theme][k];
  }
  const logo = text(r.logoUrl, 500);
  const currency = text(r.currency, 10).toUpperCase();
  const zone = text(r.timeZone, 60);
  return {
    displayName: text(r.displayName, 80),
    logoUrl: /^https:\/\//.test(logo) || logo.startsWith("/") ? logo : "",
    theme,
    colors,
    currency: currency && validCurrency(currency) ? currency : "INR",
    locale: text(r.locale, 20) || "en-IN",
    timeZone: zone && validZone(zone) ? zone : "Asia/Kolkata",
  };
}

/** The --or-* CSS variables for these colours. */
export const brandCssVars = (brand) =>
  Object.fromEntries(Object.entries(brand.colors || {}).map(([k, v]) => [CSS_VAR[k], v]));

/** Money in the restaurant's currency and locale, e.g. "₹1,234.50". */
export function formatBrandMoney(amount, brand) {
  const n = Number(amount) || 0;
  try {
    return new Intl.NumberFormat(brand?.locale || "en-IN", { style: "currency", currency: brand?.currency || "INR" }).format(n);
  } catch {
    return `${brand?.currency || "INR"} ${n.toFixed(2)}`;
  }
}

/** A date and time in the restaurant's time zone. */
export function formatBrandTime(value, brand) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(brand?.locale || "en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: brand?.timeZone || "Asia/Kolkata" }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/** Puts the branding on the page: colours, title, favicon. */
export function applyBranding(brand, doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return;
  const root = doc.documentElement;
  for (const [name, value] of Object.entries(brandCssVars(brand))) root.style.setProperty(name, value);
  if (brand.displayName) doc.title = brand.displayName;
  if (brand.logoUrl) {
    let link = doc.querySelector('link[rel="icon"]');
    if (!link) {
      link = doc.createElement("link");
      link.rel = "icon";
      doc.head.appendChild(link);
    }
    link.href = brand.logoUrl;
  }
}

/** The restaurant's name, from branding or the older name fields. */
export const restaurantDisplayName = (data = {}) =>
  text(data?.branding?.displayName, 80) || text(data?.Restaurant_name || data?.name || data?.restaurantName, 80);

let cached = null;
const subscribers = new Set();

/**
 * Loads Restaurant/{id} once per page and applies its branding.
 * @param load  () => Promise<restaurant document data>
 */
export function loadBranding(load) {
  if (!cached) {
    cached = Promise.resolve()
      .then(load)
      .then((data) => {
        const brand = { ...normalizeBranding(data?.branding), displayName: restaurantDisplayName(data || {}) };
        applyBranding(brand);
        subscribers.forEach((fn) => fn(brand));
        return brand;
      })
      .catch(() => normalizeBranding(null));
  }
  return cached;
}

/** React hook: the branding (defaults until loaded). */
export function useBranding(load) {
  const [brand, setBrand] = useState(() => normalizeBranding(null));
  useEffect(() => {
    let live = true;
    loadBranding(load).then((b) => { if (live) setBrand(b); });
    return () => { live = false; };
  }, [load]);
  return brand;
}

/** For tests: forget the loaded branding. */
export const resetBrandingCache = () => { cached = null; };
