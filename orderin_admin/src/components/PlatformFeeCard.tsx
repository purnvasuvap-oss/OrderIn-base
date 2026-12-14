import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';

type Mode = 'percent' | 'flat';
const METHODS = ['Online', 'Cash', 'Card'] as const;

export interface PlatformFeeSettings {
  enabled: boolean;
  label: string;
  mode: Mode;
  value: number;
  appliesTo: string[];
  /** Also on orders staff and the POS place (default on: every order pays it). */
  staffOrders?: boolean;
  // Optional tax on the fee (e.g. GST 18% in India, VAT elsewhere). Off when rate is 0.
  tax?: { label: string; rate: number; included: boolean } | null;
}

export const DEFAULT_PLATFORM_FEE: PlatformFeeSettings = {
  enabled: true,
  label: 'Platform charge',
  mode: 'percent',
  value: 5,
  appliesTo: [...METHODS],
  staffOrders: true,
};

/** Returns an error message, or null when the settings can be saved. */
export function validatePlatformFee(fee: PlatformFeeSettings): string | null {
  if (!fee.label.trim()) return 'Give the fee a name customers will see.';
  // Same rule as the billing engine: not a tax name, not a payment/gateway fee.
  if (/\b(c|s|i|u)?gst\b|\bvat\b|\btax(es)?\b|razorpay|payment|gateway/i.test(fee.label)) {
    return 'Customers must not see this as a tax (GST, VAT...) or a payment/gateway fee. Try "Platform charge".';
  }
  if (!Number.isFinite(fee.value) || fee.value < 0) return 'Enter a fee of 0 or more.';
  if (fee.mode === 'percent' && fee.value > 50) return 'A percentage fee above 50% is not allowed.';
  if (fee.enabled && fee.appliesTo.length === 0) return 'Pick at least one payment method.';
  if (fee.tax && (!Number.isFinite(fee.tax.rate) || fee.tax.rate < 0 || fee.tax.rate > 50)) return 'Enter a tax rate between 0 and 50%.';
  if (fee.tax && fee.tax.rate > 0 && !fee.tax.label.trim()) return 'Give the tax a name, such as GST or VAT.';
  return null;
}

/**
 * OrderIn's fee for one restaurant, stored at
 * Restaurant/{id}/settings/billing.platformFee (the restaurant's own charges
 * and taxes in the same document are edited from their Finance page).
 */
export function PlatformFeeCard({ restaurantId }: { restaurantId: string }) {
  const [fee, setFee] = useState<PlatformFeeSettings>(DEFAULT_PLATFORM_FEE);
  const [valueText, setValueText] = useState(String(DEFAULT_PLATFORM_FEE.value));
  const [taxRateText, setTaxRateText] = useState('0');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const ref = doc(db, 'Restaurant', restaurantId, 'settings', 'billing');
    return onSnapshot(
      ref,
      (snap) => {
        const stored = (snap.exists() ? snap.data().platformFee : null) || {};
        const next: PlatformFeeSettings = {
          ...DEFAULT_PLATFORM_FEE,
          ...stored,
          appliesTo: Array.isArray(stored.appliesTo) ? stored.appliesTo : [...METHODS],
        };
        setFee(next);
        setValueText(String(next.value));
        setTaxRateText(String(next.tax?.rate ?? 0));
        setLoading(false);
      },
      (err) => {
        setMessage({ tone: 'error', text: `Couldn't load the fee: ${err.message}` });
        setLoading(false);
      },
    );
  }, [restaurantId]);

  const save = async () => {
    const rate = Number(taxRateText || 0);
    const next: PlatformFeeSettings = {
      ...fee,
      value: Number(valueText),
      tax: rate > 0 || !Number.isFinite(rate)
        ? { label: (fee.tax?.label || 'GST').trim(), rate, included: fee.tax?.included === true }
        : null,
    };
    const error = validatePlatformFee(next);
    if (error) {
      setMessage({ tone: 'error', text: error });
      return;
    }
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'Restaurant', restaurantId, 'settings', 'billing'),
        { platformFee: { ...next, label: next.label.trim() }, platformFeeUpdatedAt: serverTimestamp() },
        { merge: true },
      );
      setMessage({ tone: 'ok', text: 'Saved. New orders use this fee.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const toggleMethod = (m: string) =>
    setFee((f) => ({ ...f, appliesTo: f.appliesTo.includes(m) ? f.appliesTo.filter((x) => x !== m) : [...f.appliesTo, m] }));

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };

  if (loading) return <div style={box}><p style={{ color: '#94a3b8' }}>Loading platform fee…</p></div>;

  return (
    <section style={box} aria-labelledby={`platform-fee-${restaurantId}`}>
      <h3 id={`platform-fee-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>Platform fee</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        Added to every order for this restaurant (online, card and cash) and kept by OrderIn. Staff and POS orders get it
        too unless you untick &quot;Also on staff and POS orders&quot; below. Cash bills are rounded to the rupee. Customers see
        it openly under the name below (default &quot;Platform charge&quot;), never named as a tax.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', color: '#e2e8f0' }}>
          <input type="checkbox" checked={fee.enabled} onChange={(e) => setFee({ ...fee, enabled: e.target.checked })} />
          Charge a platform fee
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          Name on the bill
          <input style={input} value={fee.label} onChange={(e) => setFee({ ...fee, label: e.target.value })} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          Type
          <select style={input} value={fee.mode} onChange={(e) => setFee({ ...fee, mode: e.target.value as Mode })}>
            <option value="percent">% of items</option>
            <option value="flat">Fixed amount per order</option>
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          {fee.mode === 'percent' ? 'Percent' : 'Amount (₹)'}
          <input style={{ ...input, width: '6rem' }} inputMode="decimal" value={valueText} onChange={(e) => setValueText(e.target.value)} />
        </label>
        <fieldset style={{ border: 0, display: 'flex', gap: '0.5rem', color: '#e2e8f0', padding: 0 }}>
          <legend style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Payment methods</legend>
          {METHODS.map((m) => (
            <label key={m} style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
              <input type="checkbox" checked={fee.appliesTo.includes(m)} onChange={() => toggleMethod(m)} />
              {m}
            </label>
          ))}
        </fieldset>
        <label style={{ display: 'flex', gap: '0.3rem', alignItems: 'center', color: '#e2e8f0' }}>
          <input type="checkbox" checked={fee.staffOrders !== false} onChange={(e) => setFee({ ...fee, staffOrders: e.target.checked })} />
          Also on staff and POS orders
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          Tax on the fee (name)
          <input
            style={{ ...input, width: '7rem' }}
            value={fee.tax?.label ?? 'GST'}
            onChange={(e) => setFee({ ...fee, tax: { label: e.target.value, rate: fee.tax?.rate ?? 0, included: fee.tax?.included === true } })}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          Tax rate % (0 = none)
          <input style={{ ...input, width: '5rem' }} inputMode="decimal" value={taxRateText} onChange={(e) => setTaxRateText(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', color: '#94a3b8' }}>
          The tax is
          <select
            style={input}
            value={fee.tax?.included === true ? 'included' : 'added'}
            onChange={(e) => setFee({ ...fee, tax: { label: fee.tax?.label ?? 'GST', rate: fee.tax?.rate ?? 0, included: e.target.value === 'included' } })}
          >
            <option value="added">added on top (its own bill line)</option>
            <option value="included">inside the fee (bill shows the split)</option>
          </select>
        </label>
        <button type="button" className="btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save fee'}
        </button>
      </div>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ marginTop: '0.5rem', color: message.tone === 'error' ? '#f87171' : '#34d399' }}>
          {message.text}
        </p>
      )}
    </section>
  );
}
