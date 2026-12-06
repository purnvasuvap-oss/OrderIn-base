import { useEffect, useState } from 'react';
import { app } from '../config/firebase';
import { getRouteAccount, setRouteAccount, validateRouteAccountId } from '../lib/onlinePayment';

/**
 * The restaurant's Razorpay Route linked account: where its share of each
 * online payment goes. Stored server-side only
 * (Restaurant/{id}/private/payments), so it is read and saved through
 * order-functions (admins only). With no account, online payment for this
 * restaurant is refused and diners pay at the counter.
 */
export function PayoutAccountCard({ restaurantId }: { restaurantId: string }) {
  const [accountId, setAccountId] = useState('');
  const [name, setName] = useState('');
  const [deduct, setDeduct] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    getRouteAccount(app, restaurantId)
      .then((a) => { if (live) { setAccountId(a.routeAccountId || ''); setName(a.name || ''); setDeduct(a.deductDuesFromTransfers === true); } })
      .catch((err: Error) => { if (live) setMessage({ tone: 'error', text: `Couldn't load the payout account: ${err.message}` }); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [restaurantId]);

  const save = async () => {
    const problem = validateRouteAccountId(accountId);
    if (problem) { setMessage({ tone: 'error', text: problem }); return; }
    setSaving(true);
    setMessage(null);
    try {
      await setRouteAccount(app, { rid: restaurantId, routeAccountId: accountId.trim(), name: name.trim(), deductDuesFromTransfers: deduct });
      setMessage({ tone: 'ok', text: accountId.trim() ? 'Saved. Online payments now go to this account.' : 'Removed. Online payment is off for this restaurant.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };
  const field = { display: 'flex', flexDirection: 'column' as const, fontSize: '0.8rem', color: '#94a3b8' };

  if (loading) return <div style={box}><p style={{ color: '#94a3b8' }}>Loading payout account…</p></div>;

  return (
    <section style={box} aria-labelledby={`payout-${restaurantId}`}>
      <h3 id={`payout-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>Online payout account</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        The Razorpay Route linked account that receives this restaurant&apos;s share of online payments.
        Leave it empty to turn online payment off here (diners then pay at the counter).
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
        <label style={field}>
          Linked account ID
          <input style={{ ...input, width: '16rem' }} placeholder="acc_…" value={accountId} onChange={(e) => setAccountId(e.target.value)} />
        </label>
        <label style={field}>
          Name (for your records)
          <input style={{ ...input, width: '12rem' }} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="button" className="btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save account'}
        </button>
      </div>
      <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', marginTop: '0.75rem', fontSize: '0.85rem', color: '#cbd5e1' }}>
        <input type="checkbox" checked={deduct} onChange={(e) => setDeduct(e.target.checked)} />
        <span>
          Keep back unpaid platform charges from online payouts (off by default). Charges this restaurant owes on cash and
          card orders are taken from its share of later online payments, never down to zero, and shown on each order.
        </span>
      </label>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ marginTop: '0.5rem', color: message.tone === 'error' ? '#f87171' : '#34d399' }}>
          {message.text}
        </p>
      )}
    </section>
  );
}
