import { topRestaurantsByVolume } from '../topRestaurants';

const r = (id: string, Restaurant_name = '') => ({ id, Restaurant_name });
const t = (restaurantId: string, grossAmount: number, status: 'Paid' | 'Pending' | 'Failed' | 'Refunded' = 'Paid') => ({ restaurantId, grossAmount, status });

describe('topRestaurantsByVolume', () => {
  it('gives restaurants with no orders a 0 row', () => {
    expect(topRestaurantsByVolume([r('a', 'A'), r('b', 'B')], [t('b', 10)])).toEqual([
      { id: 'b', name: 'B', volume: 10 },
      { id: 'a', name: 'A', volume: 0 },
    ]);
  });

  it('counts cash orders with no status, but not failed or refunded ones', () => {
    const rows = topRestaurantsByVolume([r('a', 'A')], [t('a', 100, 'Pending'), t('a', 50), t('a', 999, 'Failed'), t('a', 999, 'Refunded')]);
    expect(rows[0].volume).toBe(150);
  });

  it('falls back to the id when a restaurant has no name', () => {
    expect(topRestaurantsByVolume([r('orderin_restaurant_9', '  ')], [])[0].name).toBe('orderin_restaurant_9');
  });

  it('breaks ties by name and keeps at most the limit', () => {
    const rows = topRestaurantsByVolume([r('c', 'C'), r('a', 'A'), r('b', 'B')], [], 2);
    expect(rows.map((x) => x.name)).toEqual(['A', 'B']);
  });

  it('ignores orders for restaurants that are not in the list', () => {
    expect(topRestaurantsByVolume([r('a', 'A')], [t('gone', 500)])).toEqual([{ id: 'a', name: 'A', volume: 0 }]);
  });
});
