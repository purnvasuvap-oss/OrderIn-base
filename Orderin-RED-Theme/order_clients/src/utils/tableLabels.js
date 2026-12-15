// GENERATED from shared/staff/tableLabels.js by scripts/sync-shared.js. Do not edit this copy.

// Phone card layout for wide staff tables (menu and inventory).
// Copied into each staff app's src/utils/tableLabels.js by scripts/sync-shared.js: edit this file.
//
// mobile-fixes.css shows each row of these tables as a card on phones, with
// every value next to its column name. CSS cannot read the column name, so
// this copies each heading into data-label on the cells of that column, and
// keeps doing it as rows are added or changed. Nothing changes on desktop.

export const CARD_TABLES = 'table.menu-table, table.Inventory-inventory-table';

/** The heading text of a <th>, without sort arrows. */
export const headingText = (th) => String(th?.textContent || '').replace(/[▼▲⇅↑↓↕]/g, '').replace(/\s+/g, ' ').trim();

/** Sets data-label on every body cell of `table` from its header row. */
export function labelTable(table) {
  const heads = [...table.querySelectorAll('thead tr:last-child th')].map(headingText);
  table.querySelectorAll('tbody tr').forEach((tr) => {
    let col = 0;
    [...tr.children].forEach((cell) => {
      const label = cell.colSpan > 1 ? '' : heads[col] || '';
      if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label);
      col += cell.colSpan || 1;
    });
  });
}

/** Labels the card tables now and whenever the page changes. Returns a stop function. */
export function startTableLabels(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof MutationObserver === 'undefined') return () => {};
  const run = () => root.querySelectorAll(CARD_TABLES).forEach(labelTable);
  let queued = false;
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  // Only added or removed nodes are watched, so setting data-label does not re-trigger it.
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    schedule(() => { queued = false; run(); });
  });
  observer.observe(root.body || root, { childList: true, subtree: true, characterData: true });
  run();
  return () => observer.disconnect();
}
