/**
 * The platform charge ledger (TODO B4), read through order-functions
 * (admins only; the platformDues and platformSettlements collections are
 * closed to every browser).
 *  - Collected: OrderIn's share of online payments, kept through Route.
 *  - Owed: the charge on cash, card, staff and POS orders, which the
 *    restaurant received in full and owes OrderIn.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from 'firebase/functions';
import type { FirebaseApp } from 'firebase/app';

const orderFunction = (app: FirebaseApp, name: string) => {
  const fns = getFunctions(app, 'asia-south1');
  const base = String(import.meta.env.VITE_ORDER_FUNCTIONS_BASE_URL || '').replace(/\/+$/, '');
  return base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
};

export interface LedgerRow {
  rid: string;
  name: string;
  collected: number;
  collectedOrders: number;
  owed: number;
  owedOrders: number;
  settled: number;
  beingDeducted: number;
  balance: number;
}
export interface PlatformSettlement {
  id: string;
  rid: string;
  method: 'manual' | 'route_deduction';
  amount: number;
  count: number;
  note?: string;
  at: string;
}
export interface PlatformLedger { month: string; rows: LedgerRow[]; settlements: PlatformSettlement[] }
export interface DuesStatement { rid: string; month: string; restaurantName: string; csv: string; lines: unknown[] }

/** "2026-12" for the current month in India time. */
export const currentMonth = (ms = Date.now()): string => {
  const d = new Date(ms + 5.5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export async function getPlatformLedger(app: FirebaseApp, month: string): Promise<PlatformLedger> {
  return (await orderFunction(app, 'platformLedger')({ month })).data as PlatformLedger;
}

export async function getDuesStatement(app: FirebaseApp, rid: string, month: string): Promise<DuesStatement> {
  return (await orderFunction(app, 'platformDuesStatement')({ rid, month })).data as DuesStatement;
}

export async function settleDues(app: FirebaseApp, rid: string, month: string, note: string): Promise<{ settlementId: string; amount: number; count: number }> {
  return (await orderFunction(app, 'settlePlatformDues')({ rid, month, note })).data as { settlementId: string; amount: number; count: number };
}

/** Saves text as a file in the browser. */
export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Splits the statement CSV back into rows (quoted cells, "" for a quote). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * The same statement as a printable page: the browser's Print dialog saves
 * it as a PDF. Built from the server's CSV, so both always say the same.
 */
export function statementHtml(csv: string, title: string): string {
  const rows = parseCsv(csv);
  const headAt = rows.findIndex((r) => r[0] === 'Date');
  const info = rows.slice(0, Math.max(headAt, 0)).filter((r) => r.length > 1 && r[0]);
  const header = headAt >= 0 ? rows[headAt] : [];
  const body = headAt >= 0 ? rows.slice(headAt + 1).filter((r) => r.some(Boolean)) : [];
  const td = (c: string, i: number) => `<td${i >= 3 && i <= 6 ? ' class="n"' : ''}>${esc(c)}</td>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:32px}
h1{font-size:20px;margin:0 0 12px}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 20px}
dt{color:#555}dd{margin:0}table{border-collapse:collapse;width:100%;font-size:13px}
th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}th{background:#f3f4f6}.n{text-align:right}
tr.t td{font-weight:700;border-bottom:none}@media print{body{margin:12mm}}
</style></head><body>
<h1>${esc(info[0]?.[1] || title)}</h1>
<dl>${info.slice(1).map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>
<table><thead><tr>${header.map((h, i) => `<th${i >= 3 && i <= 6 ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${body.map((r) => `<tr${r[0] ? '' : ' class="t"'}>${r.map(td).join('')}</tr>`).join('')}</tbody></table>
</body></html>`;
}

/** Opens the printable statement; the browser's Print dialog saves it as PDF. */
export function printStatement(csv: string, title: string) {
  const url = URL.createObjectURL(new Blob([statementHtml(csv, title)], { type: 'text/html;charset=utf-8' }));
  // Same-origin blob page: print it from here (no inline script, so the
  // admin site's Content-Security-Policy is not an issue).
  const w = window.open(url, '_blank');
  if (w) w.addEventListener('load', () => w.print(), { once: true });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
