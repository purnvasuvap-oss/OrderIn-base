/**
 * Table QR codes as a printable sheet (TODO F10). Each code opens the
 * restaurant's diner site with ?table=N, the same parameter the diner apps
 * read. The browser's Print dialog saves the sheet as a PDF.
 */
import QRCode from 'qrcode';

export const MAX_TABLES = 200;

/**
 * "https://x.web.app/" + 3 -> "https://x.web.app/?table=3". With the table's
 * key (pay-later tables, order-functions getTableQrKeys): "...?table=3&k=KEY",
 * so only someone at the table can open its tab.
 */
export function tableUrl(siteUrl: string, table: number, key = ''): string {
  const u = new URL(siteUrl);
  u.searchParams.set('table', String(table));
  if (key) u.searchParams.set('k', key);
  return u.toString();
}

/** Returns an error message, or null. */
export function validateQrRequest(siteUrl: string, from: number, to: number): string | null {
  let u: URL;
  try { u = new URL(siteUrl); } catch { return 'Enter the diner site address, e.g. https://orderin-customers.web.app'; }
  if (u.protocol !== 'https:') return 'The diner site address must start with https://';
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return 'Enter table numbers like 1 to 20.';
  if (to - from + 1 > MAX_TABLES) return `At most ${MAX_TABLES} tables per sheet.`;
  return null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

type QrSheet = { siteUrl: string; from: number; to: number; restaurantName: string; keys?: Record<string, string> };

export async function qrSheetHtml(opts: QrSheet): Promise<string> {
  const cards: string[] = [];
  for (let t = opts.from; t <= opts.to; t += 1) {
    const url = tableUrl(opts.siteUrl, t, opts.keys?.[String(t)] || '');
    const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
    cards.push(`<div class="card"><div class="name">${esc(opts.restaurantName)}</div>${svg}<div class="table">Table ${t}</div><div class="hint">Scan to see the menu and order</div></div>`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(opts.restaurantName)} table QR codes</title><style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:12mm;color:#111}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}
.card{border:1px dashed #999;border-radius:6px;padding:6mm;text-align:center;break-inside:avoid}
.card svg{width:100%;height:auto;max-width:55mm}
.name{font-weight:700;font-size:13px;margin-bottom:2mm}.table{font-size:20px;font-weight:800;margin-top:2mm}.hint{font-size:10px;color:#555}
@media print{body{margin:8mm}}
</style></head><body><div class="grid">${cards.join('')}</div></body></html>`;
}

export async function printQrSheet(opts: QrSheet) {
  const url = URL.createObjectURL(new Blob([await qrSheetHtml(opts)], { type: 'text/html;charset=utf-8' }));
  const w = window.open(url, '_blank');
  if (w) w.addEventListener('load', () => w.print(), { once: true });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
