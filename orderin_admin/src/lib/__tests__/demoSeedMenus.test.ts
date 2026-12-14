// The demo menus in /demo-seed are imported with Admin -> restaurant ->
// Settings -> "Import menu from CSV". Check each file passes that importer.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseMenuCsv } from '../menuImport';

const dir = join(__dirname, '..', '..', '..', '..', 'demo-seed');
const read = (name: string) => parseMenuCsv(readFileSync(join(dir, name), 'utf8'));
const FILES = ['maroon-menu.csv', 'green-menu.csv', 'dessert-menu.csv', 'stadium-menu.csv'];
const ALCOHOL = /\b(whisk(e)?y|vodka|rum|gin|brandy|scotch|beer|wine|cocktail|liqueur|tequila)\b/i;

describe('demo-seed menus', () => {
  it.each(FILES)('%s imports with no errors: 12-16 dishes in 4-5 categories, no alcohol', (file) => {
    const { items, errors } = read(file);
    expect(errors).toEqual([]);
    expect(items.length).toBeGreaterThanOrEqual(12);
    expect(items.length).toBeLessThanOrEqual(16);
    const categories = new Set(items.map((i) => i.category));
    expect(categories.size).toBeGreaterThanOrEqual(4);
    expect(categories.size).toBeLessThanOrEqual(5);
    for (const i of items) expect(`${i.name} ${i.category}`).not.toMatch(ALCOHOL);
  });

  it('the Maroon menu has the round-price dishes for bill checks and the Party Combo dishes', () => {
    const byName = Object.fromEntries(read('maroon-menu.csv').items.map((i) => [i.name, i.price]));
    expect(byName).toMatchObject({
      'Plain Dosa': '100', 'Penne Arrabbiata': '250', 'Veg Thali': '400',
      Margherita: '399', 'Garlic bread': '149', Coke: '129', Mojito: '159', Lassi: '129',
    });
    // Party Combo preview: 399 + 149 + Mojito 159 + Coke/Lassi 129 = 836, minus 137 = 699.
  });
});

describe('demo-seed menus look like real menus', () => {
  it.each(FILES)('%s has no test-named dishes or categories', (file) => {
    for (const i of read(file).items) expect(`${i.name} ${i.category} ${i.description ?? ''}`).not.toMatch(/\btest(ing)?\b|for checking/i);
  });
});
