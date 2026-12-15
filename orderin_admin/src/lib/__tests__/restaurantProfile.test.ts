import { describe, it, expect } from 'vitest';
import { EMPTY_RESTAURANT, nextRestaurantId, toRestaurantDoc, validateNewRestaurant } from '../restaurantProfile';

const good = {
  ...EMPTY_RESTAURANT,
  id: 'orderin_restaurant_8',
  Restaurant_name: 'Spice Route',
  address: '12 MG Road, Bengaluru 560001',
  phone: '+91 98765 43210',
  about: 'South Indian breakfasts and North Indian curries, cooked fresh all day.',
  openingHours: 'Mon–Sun 8:00 AM – 11:00 PM',
};

describe('nextRestaurantId', () => {
  it('counts both spellings and skips other IDs', () => {
    expect(nextRestaurantId(['orderin_restaurant_4', 'orderin_restuarant_7', 'orderin_restaurant_pos'])).toBe('orderin_restaurant_8'); // cspell:disable-line
    expect(nextRestaurantId([])).toBe('orderin_restaurant_1');
  });
});

describe('validateNewRestaurant', () => {
  it('accepts a complete profile', () => {
    expect(validateNewRestaurant(good, ['orderin_restaurant_1'])).toEqual({});
  });
  it('requires name, address, phone, about and opening hours', () => {
    const errs = validateNewRestaurant({ ...EMPTY_RESTAURANT, id: 'x' });
    expect(Object.keys(errs).sort()).toEqual(['Restaurant_name', 'about', 'address', 'openingHours', 'phone']);
  });
  it('rejects a taken or malformed ID and a bad email', () => {
    expect(validateNewRestaurant(good, ['orderin_restaurant_8']).id).toMatch(/already exists/);
    expect(validateNewRestaurant({ ...good, id: 'bad id!' }).id).toBeTruthy();
    expect(validateNewRestaurant({ ...good, email: 'nope' }).email).toBeTruthy();
  });
});

describe('toRestaurantDoc', () => {
  it('trims values and starts the restaurant switched off', () => {
    const d = toRestaurantDoc({ ...good, Restaurant_name: '  Spice Route ' });
    expect(d.Restaurant_name).toBe('Spice Route');
    expect(d.status).toBe('Off');
    expect(d.acceptingOrders).toBe(false);
  });
});
