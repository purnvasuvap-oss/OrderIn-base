// GENERATED from shared/staff/tableLabels.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { labelTable, startTableLabels, headingText } from './tableLabels';

const html = `<table class="menu-table"><thead><tr><th>Category <span>▼</span></th><th>Name</th><th>Price</th><th>Delete</th></tr></thead>
<tbody><tr><td>Drinks</td><td>Coke</td><td>129</td><td><button>Edit</button></td></tr>
<tr><td colspan="4">No more dishes</td></tr></tbody></table>`;

describe('tableLabels', () => {
  it('drops sort arrows from headings', () => {
    const th = document.createElement('th');
    th.innerHTML = 'Category <span>▼</span>';
    expect(headingText(th)).toBe('Category');
  });

  it('labels each cell with its column heading, and leaves wide cells blank', () => {
    document.body.innerHTML = html;
    labelTable(document.querySelector('table'));
    const cells = [...document.querySelectorAll('tbody tr:first-child td')].map((td) => td.dataset.label);
    expect(cells).toEqual(['Category', 'Name', 'Price', 'Delete']);
    expect(document.querySelector('td[colspan]').dataset.label).toBe('');
  });

  it('labels rows added later', async () => {
    document.body.innerHTML = html;
    const stop = startTableLabels(document);
    const row = document.createElement('tr');
    row.innerHTML = '<td>Mains</td><td>Veg Thali</td><td>400</td><td></td>';
    document.querySelector('tbody').appendChild(row);
    await new Promise((r) => setTimeout(r, 50));
    expect(row.children[2].dataset.label).toBe('Price');
    stop();
  });
});
