import { useCallback, useEffect, useState } from 'react';
import { AppLayout } from '../layouts/AppLayout';
import { app } from '../config/firebase';
import { listDeletionRequests, processDeletion, type DeletionRequest } from '../lib/adminAuth';

/**
 * Diners' "Delete my data" requests (TODO F3). "Delete now" removes their
 * records at every restaurant and their login; bills stay for tax law,
 * without name or number. Answer within 30 days.
 */
export const DataRequestsPage = () => {
  const [rows, setRows] = useState<DeletionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // The list comes from a server function that sleeps when unused; its first
  // call can take several seconds. After 2 seconds, say so.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) { setSlow(false); return undefined; }
    const timer = setTimeout(() => setSlow(true), 2000);
    return () => clearTimeout(timer);
  }, [loading]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listDeletionRequests(app));
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't load the requests: ${(err as Error).message}` });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (r: DeletionRequest) => {
    if (!window.confirm(`Delete all data for ${r.phone}? This cannot be undone.`)) return;
    setBusy(r.id);
    setMessage(null);
    try {
      const res = await processDeletion(app, r.id);
      setMessage({ tone: 'ok', text: `Done: ${res?.customerRecords ?? 0} records deleted, ${res?.ordersAnonymised ?? 0} bills anonymised${res?.authAccount ? ', login deleted' : ''}.` });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't delete: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const cell = { padding: '0.5rem 0.75rem', borderBottom: '1px solid rgba(148,163,184,0.15)', textAlign: 'left' as const };
  const pending = rows.filter((r) => r.status === 'pending');

  return (
    <AppLayout>
      <div style={{ padding: '1.5rem', color: '#e2e8f0' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.25rem' }}>Data requests</h1>
        <p style={{ color: '#94a3b8', marginBottom: '1rem', maxWidth: 760 }}>
          Diners who asked to have their data deleted. Deleting removes their profile, saved orders, reviews and login at
          every restaurant. Bills are kept for tax records, without the name or number. Answer each request within 30 days.
        </p>
        {message && <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#4ade80', marginBottom: '0.75rem' }}>{message.text}</p>}
        {loading ? (
          <p aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {slow && <span className="data-requests-spinner" aria-hidden="true" style={{ width: '1rem', height: '1rem', border: '2px solid rgba(148,163,184,0.4)', borderTopColor: '#38bdf8', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />}
            {slow ? 'Checking for requests… the first load can take a few seconds.' : 'Loading…'}
          </p>
        ) : rows.length === 0 ? <p style={{ color: '#94a3b8' }}>No requests.</p> : (
          <table style={{ borderCollapse: 'collapse', width: '100%', maxWidth: 1000 }}>
            <thead>
              <tr>{['Requested', 'Phone', 'Restaurant', 'Reason', 'Status', ''].map((h) => <th key={h} style={{ ...cell, color: '#94a3b8', fontSize: '0.8rem' }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={cell}>{r.requestedAt.slice(0, 10)}</td>
                  <td style={cell}>{r.phone}</td>
                  <td style={cell}>{r.rid}</td>
                  <td style={cell}>{r.reason || '—'}</td>
                  <td style={cell}>{r.status === 'done' ? `Done ${String(r.doneAt || '').slice(0, 10)}` : 'Waiting'}</td>
                  <td style={cell}>
                    {r.status === 'pending' && (
                      <button type="button" className="btn-secondary" disabled={busy === r.id} onClick={() => void run(r)}>
                        {busy === r.id ? 'Deleting…' : 'Delete now'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {pending.length > 0 && <p style={{ color: '#fbbf24', marginTop: '0.75rem' }}>{pending.length} waiting.</p>}
      </div>
    </AppLayout>
  );
};
