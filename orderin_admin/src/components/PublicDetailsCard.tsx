import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Per-restaurant public details the diner apps read from the restaurant
 * document:
 * - googlePlaceId: "Share on Google?" after the in-app review (TODO F6);
 * - legal: names and contacts for the privacy, terms and refunds pages (TODO F7).
 */
export interface PublicDetails {
  googlePlaceId: string;
  legal: {
    businessName: string;
    contactEmail: string;
    grievanceOfficer: string;
    jurisdiction: string;
    refundDays: number;
    reviewed: boolean;
  };
}

export const EMPTY_PUBLIC_DETAILS: PublicDetails = {
  googlePlaceId: '',
  legal: { businessName: '', contactEmail: '', grievanceOfficer: '', jurisdiction: '', refundDays: 7, reviewed: false },
};

const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

/** Returns an error message, or null when the details can be saved. */
export function validatePublicDetails(d: PublicDetails): string | null {
  const id = d.googlePlaceId.trim();
  if (id && !PLACE_ID_RE.test(id)) return 'A Google place ID looks like "ChIJN1t_tDeuEmsRUsoyG83frY4" (letters, digits, - and _).';
  const email = d.legal.contactEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid contact email or leave it empty.';
  if (!Number.isInteger(d.legal.refundDays) || d.legal.refundDays < 1 || d.legal.refundDays > 60) return 'Refund days: a whole number from 1 to 60.';
  return null;
}

/** Reads stored values into the form, with safe defaults. */
export function fromRestaurantDoc(data: Record<string, unknown> | undefined): PublicDetails {
  const legal = (data?.legal && typeof data.legal === 'object' ? data.legal : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    googlePlaceId: str(data?.googlePlaceId),
    legal: {
      businessName: str(legal.businessName),
      contactEmail: str(legal.contactEmail),
      grievanceOfficer: str(legal.grievanceOfficer),
      jurisdiction: str(legal.jurisdiction),
      refundDays: Number.isInteger(legal.refundDays) ? (legal.refundDays as number) : 7,
      reviewed: legal.reviewed === true,
    },
  };
}

export function PublicDetailsCard({ restaurantId }: { restaurantId: string }) {
  const [details, setDetails] = useState<PublicDetails>(EMPTY_PUBLIC_DETAILS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => onSnapshot(
    doc(db, 'Restaurant', restaurantId),
    (snap) => { setDetails(fromRestaurantDoc(snap.data())); setLoading(false); },
    (err) => { setMessage({ tone: 'error', text: `Couldn't load: ${err.message}` }); setLoading(false); },
  ), [restaurantId]);

  const setLegal = (patch: Partial<PublicDetails['legal']>) => setDetails((d) => ({ ...d, legal: { ...d.legal, ...patch } }));

  const save = async () => {
    const error = validatePublicDetails(details);
    if (error) { setMessage({ tone: 'error', text: error }); return; }
    setSaving(true);
    try {
      const trim = (s: string) => s.trim();
      await setDoc(doc(db, 'Restaurant', restaurantId), {
        googlePlaceId: trim(details.googlePlaceId) || null,
        legal: {
          businessName: trim(details.legal.businessName),
          contactEmail: trim(details.legal.contactEmail),
          grievanceOfficer: trim(details.legal.grievanceOfficer),
          jurisdiction: trim(details.legal.jurisdiction),
          refundDays: details.legal.refundDays,
          reviewed: details.legal.reviewed,
        },
        publicDetailsUpdatedAt: serverTimestamp(),
      }, { merge: true });
      setMessage({ tone: 'ok', text: 'Saved. The diner app uses it on the next page load.' });
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const box = { padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)', marginTop: '1rem' };
  const input = { padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };
  const field = { display: 'flex', flexDirection: 'column' as const, fontSize: '0.8rem', color: '#94a3b8', gap: '0.25rem', minWidth: 220 };

  if (loading) return <div style={box}><p style={{ color: '#94a3b8' }}>Loading public details…</p></div>;

  return (
    <section style={box} aria-labelledby={`public-details-${restaurantId}`}>
      <h3 id={`public-details-${restaurantId}`} style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: '0.5rem' }}>Public details</h3>
      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
        Google place ID: after an in-app review, diners are asked &quot;Share on Google?&quot;, whatever their rating.
        Find it with Google&apos;s Place ID Finder. Legal details fill in the Privacy, Terms and Refunds pages; tick
        &quot;Reviewed&quot; once your lawyer has approved them, which removes the &quot;template&quot; notice.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
        <label style={field}>Google place ID
          <input style={input} value={details.googlePlaceId} onChange={(e) => setDetails({ ...details, googlePlaceId: e.target.value })} placeholder="ChIJ…" />
        </label>
        <label style={field}>Legal business name
          <input style={input} value={details.legal.businessName} onChange={(e) => setLegal({ businessName: e.target.value })} />
        </label>
        <label style={field}>Contact email for privacy requests
          <input style={input} value={details.legal.contactEmail} onChange={(e) => setLegal({ contactEmail: e.target.value })} />
        </label>
        <label style={field}>Grievance officer (name)
          <input style={input} value={details.legal.grievanceOfficer} onChange={(e) => setLegal({ grievanceOfficer: e.target.value })} />
        </label>
        <label style={field}>Governing law (place)
          <input style={input} value={details.legal.jurisdiction} onChange={(e) => setLegal({ jurisdiction: e.target.value })} placeholder="Telangana, India" />
        </label>
        <label style={field}>Refund reaches diner within (working days)
          <input style={input} type="number" min={1} max={60} value={details.legal.refundDays} onChange={(e) => setLegal({ refundDays: Number(e.target.value) })} />
        </label>
        <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', color: '#e2e8f0' }}>
          <input type="checkbox" checked={details.legal.reviewed} onChange={(e) => setLegal({ reviewed: e.target.checked })} />
          Reviewed by a lawyer
        </label>
      </div>
      <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
        <button type="button" className="btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save public details'}</button>
        {message && <span role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#4ade80', fontSize: '0.875rem' }}>{message.text}</span>}
      </div>
    </section>
  );
}
