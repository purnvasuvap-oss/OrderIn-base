/**
 * Menu import from CSV (TODO F10). One row per dish; items are written the
 * same way the staff Menu page adds them (price as text, type Veg/Non-Veg).
 *
 * Columns (header row, any order, case ignored):
 *   name*, category*, price*, type (Veg / Non-Veg, default Veg),
 *   description, availability (Yes / No, default Yes)
 */
import { parseCsv } from './platformDues';

export const MENU_CSV_TEMPLATE = [
  'name,category,price,type,description,availability',
  'Masala Dosa,Breakfast,120,Veg,Crisp dosa with potato filling,Yes',
  'Chicken Biryani,Mains,280,Non-Veg,Slow-cooked dum biryani,Yes',
].join('\n') + '\n';

export const MAX_IMPORT_ROWS = 500;

export interface MenuImportItem {
  name: string;
  category: string;
  price: string;
  type: 'Veg' | 'Non-Veg';
  description: string;
  availability: 'Yes' | 'No';
  image: string;
  promotions: boolean;
  customizations: never[];
  recipe: never[];
}

export interface MenuImportResult { items: MenuImportItem[]; errors: string[] }

/** "₹1,200.50" -> "1200.5", "Rs. 99" -> "99"; null when not one positive amount. */
export function cleanPrice(raw: string): string | null {
  // Exactly one number: "Rs. 99" and "₹1,200.50" are fine, "1.2.3" is not.
  const nums = String(raw || '').replace(/,/g, '').match(/\d+(\.\d+)?/g) || [];
  if (nums.length !== 1) return null;
  const n = Number(nums[0]);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return null;
  return String(Math.round(n * 100) / 100);
}

export function parseMenuCsv(text: string, existingNames: string[] = []): MenuImportResult {
  const rows = parseCsv(String(text || '').replace(/^﻿/, '')).filter((r) => r.some((c) => c.trim()));
  if (!rows.length) return { items: [], errors: ['The file is empty.'] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => header.indexOf(n);
  const missing = ['name', 'category', 'price'].filter((n) => col(n) < 0);
  if (missing.length) return { items: [], errors: [`Missing column(s): ${missing.join(', ')}. Download the template to see the format.`] };
  const body = rows.slice(1);
  if (body.length > MAX_IMPORT_ROWS) return { items: [], errors: [`Too many rows (${body.length}); import at most ${MAX_IMPORT_ROWS} at a time.`] };

  const seen = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const items: MenuImportItem[] = [];
  const errors: string[] = [];
  body.forEach((r, i) => {
    const line = i + 2;
    const get = (n: string) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
    const name = get('name');
    const category = get('category');
    const price = cleanPrice(get('price'));
    if (!name) { errors.push(`Row ${line}: no name.`); return; }
    if (name.length > 120) { errors.push(`Row ${line}: name is too long.`); return; }
    if (!category) { errors.push(`Row ${line} (${name}): no category.`); return; }
    if (!price) { errors.push(`Row ${line} (${name}): price "${get('price')}" is not a positive amount.`); return; }
    const key = name.toLowerCase();
    if (seen.has(key)) { errors.push(`Row ${line} (${name}): already on the menu or earlier in the file, skipped.`); return; }
    seen.add(key);
    const type = get('type').toLowerCase().includes('non') ? 'Non-Veg' : 'Veg';
    const availability = /^(no|n|false|0)$/i.test(get('availability')) ? 'No' : 'Yes';
    items.push({
      name, category, price, type, availability,
      description: get('description').slice(0, 1000),
      image: '', promotions: false, customizations: [], recipe: [],
    });
  });
  return { items, errors };
}
