import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { Banknote, Mail, Percent } from 'lucide-react';
import { db } from '../config/firebase';
import { useAppStore } from '../store';
import { DEFAULT_PLATFORM_FEE, validatePlatformFee, type PlatformFeeSettings } from './PlatformFeeCard';

/*
 * The platform owner's settings (Admin → Settings): OrderIn's fee across every
 * restaurant, the support contact, and each restaurant's settlement account.
 */

export const DEFAULT_SUPPORT_EMAIL = 'purnvasu.vap@gmail.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const cardHeading = {
  fontSize: '1.125rem',
  fontWeight: 700,
  color: '#f1f5f9',
  marginBottom: '1rem',
  display: 'flex',
  alignItems: 'center',
  gap: '0.5rem',
} as const;
const muted = { color: '#94a3b8', fontSize: '0.875rem' } as const;
const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' } as const;
const th = { textAlign: 'left', padding: '0.5rem 0.75rem', color: '#94a3b8', fontWeight: 600, fontSize: '0.8rem', borderBottom: '1px solid rgba(148,163,184,0.2)' } as const;
const td = { padding: '0.6rem 0.75rem', color: '#e2e8f0', fontSize: '0.875rem', borderBottom: '1px solid rgba(148,163,184,0.1)' } as const;

const restaurantName = (r: { Restaurant_name?: string; id: string }) => r.Restaurant_name || r.id;

/** "5% of items" / "₹10 per order" / "Off". */
export function feeSummary(fee: PlatformFeeSettings | null): string {
  if (!fee || !fee.enabled) return 'Off';
  return fee.mode === 'flat' ? `₹${fee.value} per order` : `${fee.value}% of items`;
}

/** "GST 18% added" / "GST 18% included" / "None". */
export function feeTaxSummary(fee: PlatformFeeSettings | null): string {
  if (!fee || !fee.enabled || !fee.tax || !(fee.tax.rate > 0)) return 'None';
  return `${fee.tax.label || 'GST'} ${fee.tax.rate}% ${fee.tax.included ? 'included' : 'added'}`;
}

/** "•••• 4321" for a bank account; never the whole number on screen. */
export function maskAccount(account: string | undefined | null): string {
  const digits = String(account ?? '').replace(/\s+/g, '');
  if (!digits) return '';
  return `•••• ${digits.slice(-4)}`;
}

export function PlatformFeesCard() {
  const restaurants = useAppStore((s) => s.restaurants);
  const ids = useMemo(() => restaurants.map((r) => r.id).sort().join('|'), [restaurants]);
  const [fees, setFees] = useState<Record<string, PlatformFeeSettings | null>>({});
  const [percentText, setPercentText] = useState(String(DEFAULT_PLATFORM_FEE.value));
  const [gstText, setGstText] = useState('18');
  const [included, setIncluded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const list = ids ? ids.split('|') : [];
    const offs = list.map((id) =>
      onSnapshot(
        doc(db, 'Restaurant', id, 'settings', 'billing'),
        (snap) => {
          const stored = snap.exists() ? snap.data().platformFee : null;
          setFees((f) => ({ ...f, [id]: { ...DEFAULT_PLATFORM_FEE, ...(stored || {}) } }));
        },
        () => setFees((f) => ({ ...f, [id]: null })),
      ),
    );
    return () => offs.forEach((off) => off());
  }, [ids]);

  const applyToAll = async () => {
    const value = Number(percentText);
    const rate = Number(gstText || 0);
    const next: PlatformFeeSettings = {
      ...DEFAULT_PLATFORM_FEE,
      mode: 'percent',
      value,
      tax: rate > 0 ? { label: 'GST', rate, included } : null,
    };
    const error = validatePlatformFee(next);
    if (error) {
      setMessage({ tone: 'error', text: error });
      return;
    }
    if (!restaurants.length) return;
    const ok = window.confirm(
      `Set the platform charge to ${value}% (${rate > 0 ? `GST ${rate}% ${included ? 'included' : 'added'}` : 'no GST'}) for all ${restaurants.length} restaurants? New orders use it at once.`,
    );
    if (!ok) return;
    setSaving(true);
    setMessage(null);
    try {
      for (const r of restaurants) {
        const current = fees[r.id] || DEFAULT_PLATFORM_FEE;
        await setDoc(
          doc(db, 'Restaurant', r.id, 'settings', 'billing'),
          { platformFee: { ...current, enabled: true, mode: 'percent', value, tax: next.tax }, platformFeeUpdatedAt: serverTimestamp() },
          { merge: true },
        );
      }
      setMessage({ tone: 'ok', text: `Saved for all ${restaurants.length} restaurants.` });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save every restaurant: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <h2 style={cardHeading}><Percent size={20} />Platform charge and GST</h2>
      <p style={{ ...muted, marginBottom: '1rem' }}>
        OrderIn&apos;s charge on each restaurant&apos;s orders, and the GST on that charge. Change one restaurant from its page, or set
        the same rate for all of them below.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="platform-fees">
          <thead>
            <tr><th style={th}>Restaurant</th><th style={th}>Platform charge</th><th style={th}>GST on the charge</th><th style={th}>Staff &amp; POS orders</th><th style={th} aria-label="Edit" /></tr>
          </thead>
          <tbody>
            {restaurants.length === 0 && (
              <tr><td style={td} colSpan={5}>Loading restaurants…</td></tr>
            )}
            {restaurants.map((r) => {
              const fee = fees[r.id];
              const loading = fee === undefined;
              return (
                <tr key={r.id}>
                  <td style={td}>{restaurantName(r)}</td>
                  <td style={td}>{loading ? '…' : fee === null ? "Couldn't load" : feeSummary(fee)}</td>
                  <td style={td}>{loading || fee === null ? '' : feeTaxSummary(fee)}</td>
                  <td style={td}>{loading || fee === null ? '' : fee.staffOrders === false ? 'No' : 'Yes'}</td>
                  <td style={td}><Link to={`/restaurants/${r.id}`} style={{ color: '#38bdf8' }}>Edit</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end', marginTop: '1.25rem' }}>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          Platform charge %
          <input style={{ ...input, width: '6rem' }} inputMode="decimal" value={percentText} onChange={(e) => setPercentText(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          GST % on the charge (0 = none)
          <input style={{ ...input, width: '6rem' }} inputMode="decimal" value={gstText} onChange={(e) => setGstText(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          The GST is
          <select style={input} value={included ? 'included' : 'added'} onChange={(e) => setIncluded(e.target.value === 'included')}>
            <option value="added">added on top</option>
            <option value="included">inside the charge</option>
          </select>
        </label>
        <button type="button" className="btn-primary" onClick={applyToAll} disabled={saving || restaurants.length === 0}>
          {saving ? 'Saving…' : 'Apply to all restaurants'}
        </button>
      </div>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ marginTop: '0.75rem', color: message.tone === 'error' ? '#f87171' : '#34d399' }}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SupportContactCard() {
  const [email, setEmail] = useState(DEFAULT_SUPPORT_EMAIL);
  const [saved, setSaved] = useState(DEFAULT_SUPPORT_EMAIL);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'platformConfig', 'general'),
        (snap) => {
          const value = snap.exists() && typeof snap.data().supportEmail === 'string' ? snap.data().supportEmail : DEFAULT_SUPPORT_EMAIL;
          setSaved(value);
          setEmail(value);
        },
        () => undefined,
      ),
    [],
  );

  const save = async () => {
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setMessage({ tone: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'platformConfig', 'general'), { supportEmail: value, updatedAt: serverTimestamp() }, { merge: true });
      setMessage({ tone: 'ok', text: 'Saved.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <h2 style={cardHeading}><Mail size={20} />Support contact</h2>
      <p style={{ ...muted, marginBottom: '1rem' }}>
        Where restaurants reach OrderIn for help. Current: <a href={`mailto:${saved}`} style={{ color: '#38bdf8' }} data-testid="support-email">{saved}</a>
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8', flex: '1 1 16rem' }}>
          Support email
          <input style={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button type="button" className="btn-primary" onClick={save} disabled={saving || email.trim() === saved}>
          {saving ? 'Saving…' : 'Save email'}
        </button>
      </div>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ marginTop: '0.75rem', color: message.tone === 'error' ? '#f87171' : '#34d399' }}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SettlementDetailsCard() {
  const restaurants = useAppStore((s) => s.restaurants);
  return (
    <div className="card">
      <h2 style={cardHeading}><Banknote size={20} />Settlement details</h2>
      <p style={{ ...muted, marginBottom: '1rem' }}>
        The bank account each restaurant is paid into. Add or correct one from the restaurant&apos;s page; payouts are on the{' '}
        <Link to="/settlements" style={{ color: '#38bdf8' }}>Settlements</Link> page.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="settlement-details">
          <thead>
            <tr><th style={th}>Restaurant</th><th style={th}>Account</th><th style={th}>IFSC</th><th style={th}>Status</th></tr>
          </thead>
          <tbody>
            {restaurants.length === 0 && (
              <tr><td style={td} colSpan={4}>Loading restaurants…</td></tr>
            )}
            {restaurants.map((r) => {
              const acct = maskAccount(r.account);
              const ready = Boolean(acct && r.IFSC);
              return (
                <tr key={r.id}>
                  <td style={td}><Link to={`/restaurants/${r.id}`} style={{ color: '#e2e8f0' }}>{restaurantName(r)}</Link></td>
                  <td style={td}>{acct || '—'}</td>
                  <td style={td}>{r.IFSC || '—'}</td>
                  <td style={{ ...td, color: ready ? '#34d399' : '#fbbf24' }}>{ready ? 'Ready' : 'Bank details missing'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
