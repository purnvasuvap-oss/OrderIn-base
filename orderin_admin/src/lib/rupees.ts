/** Rupee amount with 2 decimals ("6.35"). Amounts come straight from stored
 * transactions, where GST and fee splits can carry float noise such as
 * 6.350000000000001. Non-numbers are shown as they are. */
export const rupees = (value: unknown): string => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && value !== '' && value !== null ? n.toFixed(2) : String(value ?? '');
};
