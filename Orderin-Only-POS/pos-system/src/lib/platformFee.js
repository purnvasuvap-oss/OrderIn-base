// The OrderIn platform charge on POS orders (TODO B4: every order pays it).
// The setting is Restaurant/{rid}/settings/billing.platformFee, set by an
// OrderIn admin. The POS keeps the last copy it saw so it works offline;
// before it has ever seen one it uses the platform default (5%).
// The server works out what the restaurant owes from its own copy of the
// setting (order-functions posOrderDues), not from what the POS saved.
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db, firebaseEnabled, RESTAURANT_ID } from "./firebase";

const KEY = "orderin_pos_platform_fee";
const DEFAULT = { enabled: true, label: "Platform charge", mode: "percent", value: 5, staffOrders: true, tax: null };
const TAX_WORDS = /\b(gst|cgst|sgst|igst|vat|tax)\b/i;

export function normalizePlatformFee(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const value = Number(r.value ?? DEFAULT.value);
  const label = String(r.label || DEFAULT.label).trim();
  const rate = Number(r.tax?.rate);
  return {
    enabled: r.enabled !== false && value > 0,
    label: label && !TAX_WORDS.test(label) ? label : DEFAULT.label,
    mode: r.mode === "flat" ? "flat" : "percent",
    value: Number.isFinite(value) ? value : 0,
    staffOrders: r.staffOrders !== false,
    tax: rate > 0 ? { label: String(r.tax.label || "Tax"), rate, included: r.tax.included !== false } : null,
  };
}

export function getPlatformFeeConfig() {
  try {
    const saved = localStorage.getItem(KEY);
    return normalizePlatformFee(saved ? JSON.parse(saved) : DEFAULT);
  } catch {
    return normalizePlatformFee(DEFAULT);
  }
}

export function savePlatformFeeConfig(raw) {
  try { localStorage.setItem(KEY, JSON.stringify(raw || DEFAULT)); } catch { /* private mode */ }
}

/**
 * The charge on a bill whose food (after discounts) is `taxable`, worked out
 * like the shared billing engine (in paise, half up). `amount` is what is
 * added to the total (the charge, plus its tax when added on top).
 */
export function platformFeeFor(taxable, cfg = getPlatformFeeConfig()) {
  const none = { amount: 0, fee: 0, feeTax: 0, label: cfg.label, taxLabel: cfg.tax?.label || "" };
  const netMinor = Math.round((Number(taxable) || 0) * 100);
  if (!cfg.enabled || !cfg.staffOrders || netMinor <= 0) return none;
  const feeMinor = cfg.mode === "flat" ? Math.round(cfg.value * 100) : Math.round((netMinor * cfg.value) / 100);
  if (feeMinor <= 0) return none;
  let taxMinor = 0;
  let addMinor = feeMinor;
  if (cfg.tax && cfg.tax.included) taxMinor = feeMinor - Math.round((feeMinor * 100) / (100 + cfg.tax.rate));
  else if (cfg.tax) { taxMinor = Math.round((feeMinor * cfg.tax.rate) / 100); addMinor += taxMinor; }
  return { amount: addMinor / 100, fee: (feeMinor - (cfg.tax?.included ? taxMinor : 0)) / 100, feeTax: taxMinor / 100, label: cfg.label, taxLabel: cfg.tax?.label || "" };
}

/** Fetches the admin's current setting when online. */
export async function refreshPlatformFeeConfig() {
  if (!firebaseEnabled) return;
  try {
    const snap = await getDoc(doc(db, "Restaurant", RESTAURANT_ID, "settings", "billing"));
    savePlatformFeeConfig(snap.exists() ? snap.data().platformFee || DEFAULT : DEFAULT);
  } catch (err) {
    console.warn("Platform charge setting not refreshed:", err?.message || err);
  }
}

/**
 * Keeps the setting current while the POS is signed in: Firestore pushes
 * every admin change, and catches up by itself after the POS comes back
 * online. Returns a function that stops listening.
 */
export function watchPlatformFeeConfig() {
  if (!firebaseEnabled) return () => {};
  return onSnapshot(
    doc(db, "Restaurant", RESTAURANT_ID, "settings", "billing"),
    (snap) => savePlatformFeeConfig(snap.exists() ? snap.data().platformFee || DEFAULT : DEFAULT),
    (err) => console.warn("Platform charge setting not watched:", err?.message || err),
  );
}
