// GENERATED from shared/staff/stockQuantity.js by scripts/sync-shared.js. Do not edit this copy.

// Stock quantities. Source: shared/staff/stockQuantity.js (synced into each staff app).
//
// Inventory items used to store quantity as text ("12.5 Kgs"). They now store
// a number (quantity: 12.5) with the unit in its own field (unit: "Kgs").
// These helpers read both shapes, so old and migrated documents both work.

/** The number in a quantity: 12.5 for 12.5, "12.5", "12.5 Kgs". 0 if none. */
export const stockNumber = (quantity) => {
  if (typeof quantity === 'number') return Number.isFinite(quantity) ? quantity : 0;
  const n = parseFloat(String(quantity ?? '').trim().split(/\s+/)[0]);
  return Number.isFinite(n) ? n : 0;
};

/** The unit: the item's unit field, else the text after the number. */
export const stockUnit = (item) => {
  if (item && typeof item.unit === 'string' && item.unit.trim()) return item.unit.trim();
  const q = item && item.quantity;
  if (typeof q === 'string') return q.trim().split(/\s+/).slice(1).join(' ');
  return '';
};

/** Rounds to 3 decimals so repeated deductions don't drift (0.1 + 0.2). */
export const roundStock = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

/** "12.5 Kgs" for display. */
export const formatStock = (item) => {
  const n = roundStock(stockNumber(item && item.quantity));
  const unit = stockUnit(item);
  return unit ? `${n} ${unit}` : String(n);
};
