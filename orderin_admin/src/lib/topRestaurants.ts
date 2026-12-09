import type { Restaurant, Transaction } from '../types';

export interface RestaurantVolume {
  id: string;
  name: string;
  volume: number;
}

/** Orders that count towards volume: online, cash and card alike. Failed and
 * refunded orders are left out. Cash orders often carry no payment status, so
 * "Pending" still counts. */
export const countsTowardsVolume = (t: Pick<Transaction, 'status'>): boolean =>
  t.status !== 'Failed' && t.status !== 'Refunded';

/** Every restaurant gets a row, even with no orders (volume 0). Sorted by
 * volume, high to low, then by name so ties keep a steady order. */
export const topRestaurantsByVolume = (
  restaurants: Array<Pick<Restaurant, 'id' | 'Restaurant_name'>>,
  transactions: Array<Pick<Transaction, 'restaurantId' | 'grossAmount' | 'status'>>,
  limit = 10,
): RestaurantVolume[] => {
  const rows = new Map<string, RestaurantVolume>();
  for (const r of restaurants) {
    rows.set(r.id, { id: r.id, name: String(r.Restaurant_name || '').trim() || r.id, volume: 0 });
  }
  for (const t of transactions) {
    if (!countsTowardsVolume(t)) continue;
    const row = rows.get(t.restaurantId);
    if (!row) continue;
    row.volume += Number(t.grossAmount) || 0;
  }
  return [...rows.values()]
    .map((row) => ({ ...row, volume: Math.round(row.volume) }))
    .sort((a, b) => b.volume - a.volume || a.name.localeCompare(b.name))
    .slice(0, limit);
};
