// Cash has no paise in India: a cash bill rounds to the nearest rupee, with a
// "Round off" line, exactly as the diner apps' billing engine does
// (shared/billing/billing.mjs). Card, UPI and split payments stay exact.

/** Round a rupee total to the nearest whole rupee (half up). */
export function roundCashTotal(total) {
  const paise = Math.round((Number(total) || 0) * 100);
  const roundedPaise = Math.floor((paise + 50) / 100) * 100;
  return { total: roundedPaise / 100, roundOff: (roundedPaise - paise) / 100 };
}

/** True when every payment line is Cash (a split with any card/UPI stays exact). */
export const isAllCash = (payments) =>
  Array.isArray(payments) && payments.length > 0 && payments.every((p) => p?.method === "Cash");

/** Apply the cash rule to computed totals: adds `roundOff` (0 when not cash). */
export function applyCashRounding(totals, paymentMethod) {
  if (paymentMethod !== "Cash") return { ...totals, roundOff: 0 };
  const { total, roundOff } = roundCashTotal(totals.total);
  return { ...totals, total, roundOff };
}
