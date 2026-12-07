import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * White-label settings for a restaurant's diner app (TODO F9), saved as
 * Restaurant/{id}.branding. What the diner app really applies today:
 * - name: browser tab title and the top of bills;
 * - logo: browser tab icon;
 * - theme/colours: the --or-* colour variables, which only the Maroon,
 *   Green and Stadium apps use (the other apps' colours are written into
 *   their CSS, so they don't change yet);
 * - time zone: copied to settings/billing.invoice for the invoice year.
 * Currency is not offered: most diner screens print "₹" directly.
 */
export const THEME_NAMES = ['', 'maroon', 'green', 'stadium', 'black', 'red', 'olive', 'dessert'] as const;
const COLOR_KEYS = ['background', 'surface', 'accent', 'accentDark', 'text'] as const;
type ColorKey = typeof COLOR_KEYS[number];

export interface Branding {
  displayName: string;
  logoUrl: string;
  theme: string;
  colors: Record<ColorKey, string>;
  currency: string;
  locale: string;
  timeZone: string;
}

export const EMPTY_BRANDING: Branding = {
  displayName: '',
  logoUrl: '',
  theme: '',
  colors: { background: '', surface: '', accent: '', accentDark: '', text: '' },
  currency: 'INR',
  locale: 'en-IN',
  timeZone: 'Asia/Kolkata',
};

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Returns an error message, or null when the branding can be saved. */
export function validateBranding(b: Branding): string | null {
  if (b.displayName.trim().length > 80) return 'Name: at most 80 characters.';
  const logo = b.logoUrl.trim();
  if (logo && !/^https:\/\/\S+$/.test(logo) && !/^\/\S+$/.test(logo)) return 'Logo: an https:// link (or a path like /logo.png).';
  if (!(THEME_NAMES as readonly string[]).includes(b.theme)) return 'Pick a theme from the list.';
  for (const k of COLOR_KEYS) {
    const v = b.colors[k].trim();
    if (v && !HEX_RE.test(v)) return `Colour "${k}": a hex colour like #F2BB46, or leave it empty.`;
  }
  const currency = b.currency.trim().toUpperCase();
  const known = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : null;
  if (!/^[A-Z]{3}$/.test(currency) || (known && !known.includes(currency))) return 'Currency: a 3-letter code like INR, USD or EUR.';
  try { new Intl.NumberFormat(b.locale.trim() || 'x'); } catch { return 'Number format: a locale like en-IN or de-DE.'; }
  try { new Intl.DateTimeFormat('en', { timeZone: b.timeZone.trim() }); } catch { return 'Time zone: a name like Asia/Kolkata or Europe/Berlin.'; }
  return null;
}

/** Reads stored values into the form, with safe defaults. */
export function brandingFromDoc(data: Record<string, unknown> | undefined): Branding {
  const raw = (data?.branding && typeof data.branding === 'object' ? data.branding : {}) as Record<string, unknown>;
  const colors = (raw.colors && typeof raw.colors === 'object' ? raw.colors : {}) as Record<string, unknown>;
  const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
  return {
    displayName: str(raw.displayName),
    logoUrl: str(raw.logoUrl),
    theme: (THEME_NAMES as readonly string[]).includes(str(raw.theme)) ? str(raw.theme) : '',
    colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, str(colors[k])])) as Record<ColorKey, string>,
    currency: str(raw.currency, 'INR'),
    locale: str(raw.locale, 'en-IN'),
    timeZone: str(raw.timeZone, 'Asia/Kolkata'),
  };
}

/** What is stored: trimmed, empty colours left out. */
export function brandingToDoc(b: Branding) {
  const colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, b.colors[k].trim()]).filter(([, v]) => v));
  return {
    displayName: b.displayName.trim(),
    logoUrl: b.logoUrl.trim(),
    theme: b.theme || null,
    colors,
    currency: b.currency.trim().toUpperCase(),
    locale: b.locale.trim(),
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
      batch.set(doc(db, 'Restaurant', restaurantId), { branding: value, brandingUpdatedAt: serverTimestamp() }, { merge: true });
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
      <h3 id={`branding-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>White-label: name, logo and tab title</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        Name: shown as the browser tab title and at the top of bills. Logo: the browser tab icon. Time zone: the invoice
        year. Theme and colours change only the Maroon, Green and Stadium diner apps for now; the other apps keep their
        built-in colours. Prices are shown in ₹.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
        <label style={field}>Name shown to diners
          <input style={input} value={branding.displayName} onChange={(e) => set({ displayName: e.target.value })} />
        </label>
        <label style={field}>Logo link (https://…)
          <input style={input} value={branding.logoUrl} onChange={(e) => set({ logoUrl: e.target.value })} />
        </label>
        <label style={field}>Theme
          <select style={input} value={branding.theme} onChange={(e) => set({ theme: e.target.value })} aria-describedby={`branding-colours-${restaurantId}`}>
            {THEME_NAMES.map((t) => <option key={t} value={t}>{t || 'App default'}</option>)}
          </select>
        </label>
        <span id={`branding-colours-${restaurantId}`} style={{ fontSize: '0.75rem', color: '#94a3b8', alignSelf: 'end' }}>Maroon, Green and Stadium apps only</span>
        {COLOR_KEYS.map((k) => (
          <label key={k} style={field}>Colour: {k}
            <input style={input} value={branding.colors[k]} placeholder="#RRGGBB" onChange={(e) => set({ colors: { ...branding.colors, [k]: e.target.value } })} />
          </label>
        ))}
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
