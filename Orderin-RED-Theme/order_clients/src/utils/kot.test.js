// GENERATED from shared/staff/kot.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { kotHtml } from './kot';

describe('kotHtml', () => {
  const order = {
    id: 'ORD-0612261',
    tableNo: 7,
    createdAtMs: Date.UTC(2026, 11, 6, 8, 30),
    items: [
      { name: 'Paneer Tikka', quantity: 2, price: 250, instructions: 'less spicy', selectedOptions: [{ group: 'Size', label: 'Large' }] },
      { name: '<b>Lassi</b>', quantity: 1, price: 80 },
    ],
  };
  const html = kotHtml(order, { restaurantName: 'Spice Route', now: new Date(Date.UTC(2026, 11, 6, 8, 31)) });

  it('lists items, quantities, options and notes with the table', () => {
    expect(html).toContain('Paneer Tikka');
    expect(html).toContain('2×');
    expect(html).toContain('Size: Large');
    expect(html).toContain('Note: less spicy');
    expect(html).toContain('Table 7');
    expect(html).toContain('3 items');
    expect(html).toContain('Spice Route');
  });
  it('shows no prices and escapes HTML', () => {
    expect(html).not.toContain('250');
    expect(html).not.toContain('<b>Lassi</b>');
    expect(html).toContain('&lt;b&gt;Lassi&lt;/b&gt;');
  });

  it('prints the dishes inside a combo, without prices', () => {
    const html = kotHtml({
      id: 'ORD-9',
      tableNo: '5',
      items: [{
        name: 'Party Combo', kind: 'combo', quantity: 2, price: 699,
        combo: { discountUnit: 137, items: [
          { name: 'Margherita', quantity: 1, unitPrice: 399, selectedOptions: [{ group: 'Crust', label: 'Thin' }] },
          { name: 'Coke', quantity: 1, unitPrice: 129 },
        ] },
      }],
    });
    expect(html).toContain('Party Combo');
    expect(html).toContain('1 × Margherita (Crust: Thin)');
    expect(html).toContain('1 × Coke');
    expect(html).not.toMatch(/699|399|129|137|₹/);
  });
});
