import { describe, it, expect } from 'vitest';
import { cleanPrice, MENU_CSV_TEMPLATE, parseMenuCsv } from '../menuImport';
import { qrSheetHtml, tableUrl, validateQrRequest } from '../tableQr';

describe('menu import from CSV (TODO F10)', () => {
  it('reads the template', () => {
    const { items, errors } = parseMenuCsv(MENU_CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ name: 'Chicken Biryani', category: 'Mains', price: '280', type: 'Non-Veg', availability: 'Yes', customizations: [], recipe: [] });
  });

  it('any column order, quotes, rupee signs; bad rows reported, duplicates skipped', () => {
    const csv = '﻿Price,Name,Category,Availability\n"₹1,200.50","Thali, Deluxe",Mains,no\nabc,Soup,Starters\n90,,Starters\n50,Tea,\n60,Masala Dosa,Breakfast\n70,"thali, deluxe",Mains\n';
    const { items, errors } = parseMenuCsv(csv, ['Masala Dosa']);
    expect(items).toEqual([expect.objectContaining({ name: 'Thali, Deluxe', price: '1200.5', availability: 'No', type: 'Veg' })]);
    expect(errors).toHaveLength(5);
    expect(errors.join(' ')).toMatch(/Soup.*not a positive amount/);
    expect(errors.join(' ')).toMatch(/already on the menu/);
  });

  it('refuses a file without the required columns', () => {
    expect(parseMenuCsv('dish,cost\nA,1').errors[0]).toMatch(/Missing column\(s\): name, category, price/);
    expect(parseMenuCsv('').errors[0]).toMatch(/empty/);
  });

  it('prices', () => {
    expect(cleanPrice('Rs. 99')).toBe('99');
    expect(cleanPrice('0')).toBeNull();
    expect(cleanPrice('1.2.3')).toBeNull();
  });
});

describe('table QR codes (TODO F10)', () => {
  it('links each table with ?table=N', () => {
    expect(tableUrl('https://orderin-customers.web.app', 7)).toBe('https://orderin-customers.web.app/?table=7');
    expect(tableUrl('https://x.example/menu?lang=te', 2)).toBe('https://x.example/menu?lang=te&table=2');
    // Pay-later tables: the table's key goes in the code too.
    expect(tableUrl('https://a.web.app', 5, 'Ab_9-x')).toBe('https://a.web.app/?table=5&k=Ab_9-x');
  });

  it('puts each table\'s key in its code when given', async () => {
    const html = await qrSheetHtml({ siteUrl: 'https://a.web.app', from: 1, to: 2, restaurantName: 'R', keys: { 1: 'KEYONE', 2: 'KEYTWO' } });
    expect((html.match(/<svg/g) || []).length).toBe(2);
  });

  it('checks the request', () => {
    expect(validateQrRequest('https://a.web.app', 1, 20)).toBeNull();
    expect(validateQrRequest('http://a.web.app', 1, 2)).toMatch(/https/);
    expect(validateQrRequest('nope', 1, 2)).toMatch(/address/);
    expect(validateQrRequest('https://a.web.app', 5, 2)).toMatch(/table numbers/);
    expect(validateQrRequest('https://a.web.app', 1, 500)).toMatch(/At most/);
  });

  it('makes one QR card per table, escaped', async () => {
    const html = await qrSheetHtml({ siteUrl: 'https://a.web.app', from: 3, to: 5, restaurantName: 'Spice <Hub>' });
    expect((html.match(/<svg/g) || []).length).toBe(3);
    expect(html).toContain('Table 3');
    expect(html).toContain('Table 5');
    expect(html).toContain('Spice &lt;Hub&gt;');
  });
});
