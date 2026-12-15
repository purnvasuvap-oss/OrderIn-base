import { useEffect, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, setDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';
import { downloadText } from '../lib/platformDues';
import { MENU_CSV_TEMPLATE, parseMenuCsv, type MenuImportResult } from '../lib/menuImport';
import { printQrSheet, validateQrRequest } from '../lib/tableQr';
import { getTableQrKeys } from '../lib/onlinePayment';
import { app } from '../config/firebase';

/** Table QR codes (PDF) and menu import from CSV, per restaurant (TODO F10). */
export function MenuToolsCard({ restaurantId }: { restaurantId: string }) {
  const [siteUrl, setSiteUrl] = useState('');
  const [name, setName] = useState('');
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(10);
  // Pay-later tables: put each table's key in its QR code.
  const [withKeys, setWithKeys] = useState(false);
  const [preview, setPreview] = useState<MenuImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => onSnapshot(doc(db, 'Restaurant', restaurantId), (snap) => {
    const d = snap.data() || {};
    setSiteUrl((u) => u || String(d.dinerSiteUrl || ''));
    setName(String(d.Restaurant_name || d.name || restaurantId));
  }), [restaurantId]);

  const printQr = async () => {
    const error = validateQrRequest(siteUrl.trim(), from, to);
    if (error) { setMessage({ tone: 'error', text: error }); return; }
    setMessage(null);
    await setDoc(doc(db, 'Restaurant', restaurantId), { dinerSiteUrl: siteUrl.trim() }, { merge: true });
    let keys: Record<string, string> | undefined;
    if (withKeys) {
      try {
        keys = await getTableQrKeys(app, restaurantId, Array.from({ length: to - from + 1 }, (_, i) => String(from + i)));
      } catch (err) {
        setMessage({ tone: 'error', text: `Couldn't get the table keys: ${(err as Error).message}` });
        return;
      }
    }
    await printQrSheet({ siteUrl: siteUrl.trim(), from, to, restaurantName: name, keys });
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    const existing = await getDocs(collection(db, 'Restaurant', restaurantId, 'menu'));
    setPreview(parseMenuCsv(await file.text(), existing.docs.map((d) => String(d.data().name || ''))));
  };

  const importItems = async () => {
    if (!preview?.items.length) return;
    setBusy(true);
    try {
      const menu = collection(db, 'Restaurant', restaurantId, 'menu');
      for (let i = 0; i < preview.items.length; i += 400) {
        const batch = writeBatch(db);
        for (const item of preview.items.slice(i, i + 400)) batch.set(doc(menu), { ...item, importedAt: serverTimestamp() });
        await batch.commit();
      }
      setMessage({ tone: 'ok', text: `Imported ${preview.items.length} dishes. Add photos from the staff Menu page.` });
      setPreview(null);
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't import: ${(err as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };
  const field = { display: 'flex', flexDirection: 'column' as const, fontSize: '0.8rem', color: '#94a3b8', gap: '0.25rem' };

  return (
    <section style={box} aria-labelledby={`menu-tools-${restaurantId}`}>
      <h3 id={`menu-tools-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>Table QR codes and menu import</h3>

      <h4 style={{ color: '#cbd5e1', fontSize: '0.9rem', margin: '0.5rem 0' }}>Table QR codes</h4>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
        <label style={{ ...field, minWidth: 300 }}>Diner site address
          <input style={input} value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://orderin-customers.web.app" />
        </label>
        <label style={field}>From table
          <input style={{ ...input, width: 90 }} type="number" min={1} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
        </label>
        <label style={field}>To table
          <input style={{ ...input, width: 90 }} type="number" min={1} value={to} onChange={(e) => setTo(Number(e.target.value))} />
        </label>
        <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', color: '#e2e8f0' }}>
          <input type="checkbox" checked={withKeys} onChange={(e) => setWithKeys(e.target.checked)} />
          Pay-later tables (add table keys)
        </label>
        <button type="button" className="btn-primary" onClick={() => void printQr()}>Print QR codes (PDF)</button>
      </div>

      <h4 style={{ color: '#cbd5e1', fontSize: '0.9rem', margin: '1rem 0 0.5rem' }}>Import menu from CSV</h4>
      <p style={{ fontSize: '0.8rem', color: '#94a3b8', marginBottom: '0.5rem' }}>
        Columns: name, category, price (required), type (Veg / Non-Veg), description, availability (Yes / No). Dishes already on the menu are skipped.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
        <button type="button" className="btn-secondary" onClick={() => downloadText('menu-template.csv', MENU_CSV_TEMPLATE)}>Download template</button>
        <label style={field}>CSV file
          <input type="file" accept=".csv,text/csv" aria-label="Menu CSV file" onChange={(e) => void readFile(e.target.files?.[0])} />
        </label>
      </div>
      {preview && (
        <div style={{ marginTop: '0.75rem', color: '#e2e8f0' }} role="region" aria-label="Import preview">
          <p>{preview.items.length} dish(es) ready to import{preview.errors.length ? `, ${preview.errors.length} row(s) skipped:` : '.'}</p>
          {preview.errors.length > 0 && (
            <ul style={{ color: '#fbbf24', fontSize: '0.8rem', margin: '0.25rem 0 0.5rem 1rem' }}>
              {preview.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          <button type="button" className="btn-primary" disabled={busy || !preview.items.length} onClick={() => void importItems()}>
            {busy ? 'Importing…' : `Import ${preview.items.length} dish(es)`}
          </button>
        </div>
      )}
      {message && <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#4ade80', fontSize: '0.875rem', marginTop: '0.5rem' }}>{message.text}</p>}
    </section>
  );
}
