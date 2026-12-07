import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * White-label settings for a restaurant's diner app (TODO F9), saved as
 * Restaurant/{id}.branding. What is offered for sale: the name, the logo,
 * the browser tab title and the time zone. Each app keeps its own colours
 * (the theme names only tell the apps apart), so no colours are offered.
 * - name: browser tab title and the top of bills;
 * - logo: browser tab icon;
 * - time zone: copied to settings/billing.invoice for the invoice year.
 * Prices are shown in ₹.
 */
export interface Branding {
  displayName: string;
  logoUrl: string;
  timeZone: string;
}

export const EMPTY_BRANDING: Branding = {
  displayName: '',
  logoUrl: '',
  timeZone: 'Asia/Kolkata',
};

/** Returns an error message, or null when the branding can be saved. */
export function validateBranding(b: Branding): string | null {
  if (b.displayName.trim().length > 80) return 'Name: at most 80 characters.';
  const logo = b.logoUrl.trim();
  if (logo && !/^https:\/\/\S+$/.test(logo) && !/^\/\S+$/.test(logo)) return 'Logo: an https:// link (or a path like /logo.png).';
  try { new Intl.DateTimeFormat('en', { timeZone: b.timeZone.trim() }); } catch { return 'Time zone: a name like Asia/Kolkata or Europe/Berlin.'; }
  return null;
}

/** Reads stored values into the form, with safe defaults. */
export function brandingFromDoc(data: Record<string, unknown> | undefined): Branding {
  const raw = (data?.branding && typeof data.branding === 'object' ? data.branding : {}) as Record<string, unknown>;
  const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
  return {
    displayName: str(raw.displayName),
    logoUrl: str(raw.logoUrl),
    timeZone: str(raw.timeZone, 'Asia/Kolkata'),
  };
}

/**
 * What is stored. The whole branding map is replaced on save, so any theme
 * or colours saved by an earlier version are cleared.
 */
export function brandingToDoc(b: Branding) {
  return {
    displayName: b.displayName.trim(),
    logoUrl: b.logoUrl.trim(),
    timeZone: b.timeZone.trim(),
  };
}

export function BrandingCard({ restaurantId }: { restaurantId: string }) {
  const [branding, setBranding] = useState<Branding>(EMPTY_BRANDING);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => onSnapshot(
    doc(db, 'Restaurant', restaurantId),
    (snap) => { setBranding(brandingFromDoc(snap.data())); setLoading(false); },
    (err) => { setMessage({ tone: 'error', text: `Couldn't load: ${err.message}` }); setLoading(false); },
  ), [restaurantId]);

  const save = async () => {
    const error = validateBranding(branding);
    if (error) { setMessage({ tone: 'error', text: error }); return; }
    setSaving(true);
    try {
      const value = brandingToDoc(branding);
      const batch = writeBatch(db);
      // mergeFields: replaces the whole branding map (clears old theme/colours).
      batch.set(doc(db, 'Restaurant', restaurantId), { branding: value, brandingUpdatedAt: serverTimestamp() }, { mergeFields: ['branding', 'brandingUpdatedAt'] });
      // Invoice numbers count per financial year in this time zone.
      batch.set(doc(db, 'Restaurant', restaurantId, 'settings', 'billing'), {
        invoice: { timeZone: value.timeZone },
      }, { merge: true });
      await batch.commit();
      setMessage({ tone: 'ok', text: 'Saved. The diner app uses it on the next page load.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };
  const field = { display: 'flex', flexDirection: 'column' as const, fontSize: '0.8rem', color: '#94a3b8', gap: '0.25rem', minWidth: 200 };
  const set = (patch: Partial<Branding>) => setBranding((b) => ({ ...b, ...patch }));

  if (loading) return <div style={box}><p style={{ color: '#94a3b8' }}>Loading white-label settings…</p></div>;

  return (
    <section style={box} aria-labelledby={`branding-${restaurantId}`}>
      <h3 id={`branding-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>White-label: name, logo, tab title and time zone</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        Name: shown as the browser tab title and at the top of bills. Logo: the browser tab icon. Time zone: the invoice
        year. Each diner app keeps its own colours. Prices are shown in ₹.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
        <label style={field}>Name shown to diners
          <input style={input} value={branding.displayName} onChange={(e) => set({ displayName: e.target.value })} />
        </label>
        <label style={field}>Logo link (https://…)
          <input style={input} value={branding.logoUrl} onChange={(e) => set({ logoUrl: e.target.value })} />
        </label>
        <label style={field}>Time zone
          <input style={input} value={branding.timeZone} onChange={(e) => set({ timeZone: e.target.value })} />
        </label>
      </div>
      <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
        <button type="button" className="btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save white-label'}</button>
        {message && <span role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#4ade80', fontSize: '0.875rem' }}>{message.text}</span>}
      </div>
    </section>
  );
}
