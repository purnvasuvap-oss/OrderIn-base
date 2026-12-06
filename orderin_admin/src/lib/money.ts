/**
 * Short rupee amounts for dashboard cards: ₹2,832 -> "₹2.8K", ₹1,20,000 ->
 * "₹1.2L", ₹2,50,00,000 -> "₹2.5Cr". Small amounts stay exact (₹451.5).
 *
 * The cards used to divide by 1,000 or 1,00,000 and round, so ₹2,832 showed
 * as "₹0.0L" or "₹0K" and looked like no money had come in (brief H4).
 */
const compactInr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  notation: 'compact',
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export const formatCompactINR = (value: number): string =>
  compactInr.format(Number.isFinite(value) ? value : 0);
