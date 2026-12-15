import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Pay-later tables (post-paid tabs), admin only. Stored at
 * Restaurant/{id}/settings/dining.postpaidAllowed; the restaurant's staff
 * choose prepaid or pay-later per table in their Dining mode screen, but
 * pay-later only works while this is on (the server checks it on every order).
 */
export function PostpaidCard({ restaurantId }: { restaurantId: string }) {
  const [allowed, setAllowed] = useState(false);
  const [mode, setMode] = useState('prepaid');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const ref = doc(db, 'Restaurant', restaurantId, 'settings', 'dining');
    return onSnapshot(
      ref,
      (snap) => {
        const d = snap.exists() ? snap.data() : {};
        setAllowed(d.postpaidAllowed === true);
        setMode(d.mode === 'postpaid' ? 'postpaid' : 'prepaid');
        setLoading(false);
      },
      (err) => {
        setMessage({ tone: 'error', text: `Couldn't load: ${err.message}` });
        setLoading(false);
      },
    );
  }, [restaurantId]);

  const save = async (next: boolean) => {
    setSaving(true);
    setMessage(null);
    try {
      await setDoc(
        doc(db, 'Restaurant', restaurantId, 'settings', 'dining'),
        { postpaidAllowed: next, postpaidAllowedUpdatedAt: serverTimestamp() },
        { merge: true },
      );
      setMessage({ tone: 'ok', text: next ? 'Pay-later tables are allowed.' : 'Pay-later tables are off. Every order is paid first.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  if (loading) return <div style={box}><p style={{ color: '#94a3b8' }}>Loading dining settings…</p></div>;

  return (
    <section style={box} aria-labelledby={`postpaid-${restaurantId}`}>
      <h3 id={`postpaid-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>Pay-later tables</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        Lets diners order in rounds and pay once at the end (Maroon apps). The restaurant then picks which tables
        are pay-later. The platform charge is still added once per table bill.
      </p>
      <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', color: '#e2e8f0' }}>
        <input
          type="checkbox"
          checked={allowed}
          disabled={saving}
          onChange={(e) => { setAllowed(e.target.checked); save(e.target.checked); }}
        />
        Allow pay-later tables
      </label>
      <p style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: '0.5rem' }}>
        Restaurant&apos;s own choice: {mode === 'postpaid' ? 'pay-later' : 'pay first'}{!allowed && mode === 'postpaid' ? ' (not active until allowed here)' : ''}
      </p>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ marginTop: '0.5rem', color: message.tone === 'error' ? '#fca5a5' : '#86efac' }}>
          {message.text}
        </p>
      )}
    </section>
  );
}
