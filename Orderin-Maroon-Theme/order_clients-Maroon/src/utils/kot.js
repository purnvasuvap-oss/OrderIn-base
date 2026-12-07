// GENERATED from shared/staff/kot.js by scripts/sync-shared.js. Do not edit this copy.

// Kitchen Order Ticket (KOT). Source: shared/staff/kot.js (synced into each staff app).
// No prices: just what the kitchen needs to cook the order.

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const optionText = (it) => {
  const opts = Array.isArray(it.selectedOptions) ? it.selectedOptions : Array.isArray(it.customizations) ? it.customizations : [];
  return opts
    .map((o) => (o && (o.label || o.option) ? `${o.group || o.label || ''}${o.group || o.option ? ': ' : ''}${o.option || o.label || ''}` : ''))
    .filter(Boolean)
    .join(', ');
};

// A combo line (Maroon): each dish in it, per combo, with its options. No prices.
const comboRows = (it) => {
  const subs = it?.kind === 'combo' && Array.isArray(it.combo?.items) ? it.combo.items : [];
  return subs
    .map((sub) => {
      const opts = optionText(sub);
      return `<div class="s">${esc(Number(sub.quantity) || 1)} × ${esc(sub.name)}${opts ? ` (${esc(opts)})` : ''}</div>`;
    })
    .join('');
};

const timeText = (order, now) => {
  const raw = order.createdAtMs || order.createdAt || order.timestamp || order.time;
  const d = raw && !Number.isNaN(new Date(raw).getTime()) ? new Date(raw) : now;
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** The ticket as an HTML string (exported for tests). */
export function kotHtml(order, { restaurantName = '', now = new Date() } = {}) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const rows = items
    .map((it) => {
      const opts = optionText(it);
      return `<tr><td class="q">${esc(it.quantity || it.qty || 1)}×</td><td><div class="n">${esc(it.name)}</div>${
        opts ? `<div class="o">${esc(opts)}</div>` : ''
      }${comboRows(it)}${it.instructions ? `<div class="i">Note: ${esc(it.instructions)}</div>` : ''}</td></tr>`;
    })
    .join('');
  const table = order?.tableNo || order?.tableNumber;
  const channel = order?.isManualOrder ? 'Staff order' : order?.source === 'swiggy' || order?.source === 'zomato' ? order.source : 'Dine-in';
  return `<!doctype html><html><head><meta charset="utf-8"><title>KOT ${esc(order?.displayOrderId || order?.id || '')}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: 'Courier New', monospace; color: #000; width: 72mm; margin: 0 auto; }
  h1 { font-size: 18px; text-align: center; margin: 0 0 2px; }
  .r { text-align: center; font-size: 12px; margin-bottom: 6px; }
  .m { display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; }
  hr { border: 0; border-top: 2px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 15px; }
  td { vertical-align: top; padding: 3px 0; }
  .q { width: 34px; font-weight: 700; }
  .n { font-weight: 700; }
  .o, .i { font-size: 12px; }
  .s { font-size: 13px; padding-left: 8px; }
  .i { font-style: italic; }
  .f { font-size: 11px; text-align: center; margin-top: 6px; }
</style></head><body>
  <h1>KOT</h1>
  ${restaurantName ? `<div class="r">${esc(restaurantName)}</div>` : ''}
  <div class="m"><span>${esc(order?.displayOrderId || order?.id || '')}</span><span>${table ? `Table ${esc(table)}` : esc(channel)}</span></div>
  <div class="m"><span>${esc(timeText(order || {}, now))}</span><span>${esc(items.reduce((s, it) => s + (Number(it.quantity || it.qty) || 1), 0))} items</span></div>
  <hr><table>${rows || '<tr><td>No items</td></tr>'}</table><hr>
  <div class="f">Printed ${esc(now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))}</div>
</body></html>`;
}

/** Prints the ticket through a hidden frame (no popup to allow). */
export function printKot(order, options = {}) {
  if (typeof document === 'undefined') return false;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = 'Kitchen order ticket';
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument || frame.contentWindow?.document;
  if (!doc) {
    frame.remove();
    return false;
  }
  doc.open();
  doc.write(kotHtml(order, options));
  doc.close();
  setTimeout(() => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } finally {
      setTimeout(() => frame.remove(), 1000);
    }
  }, 150);
  return true;
}
