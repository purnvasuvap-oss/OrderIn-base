// GENERATED from shared/staff/inventoryActivity.test.js by scripts/sync-shared.js. Do not edit this copy.

// cspell:ignore addd taked
import { describe, it, expect } from 'vitest';
import { inventoryActionMessage, ACTION_LABELS } from './inventoryActivity';

describe('inventoryActionMessage', () => {
  const rice = { name: 'Rice', itemCategory: 'Grains', unit: 'kg', locationOfStorage: 'Store' };

  it('says added to / taken from, never "addd" or "taked"', () => {
    expect(inventoryActionMessage(rice, 'add', 5)).toBe('5 kg of Rice (Grains) added to Store');
    expect(inventoryActionMessage(rice, 'take', 2)).toBe('2 kg of Rice (Grains) taken from Store');
    expect(ACTION_LABELS.add).toBe('added to');
  });

  it('copes with missing fields', () => {
    expect(inventoryActionMessage({ name: 'Salt' }, 'add', undefined)).toBe('Salt added to storage');
  });
});
