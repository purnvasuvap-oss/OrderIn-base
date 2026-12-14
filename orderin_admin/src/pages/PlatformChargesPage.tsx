import { useCallback, useEffect, useState } from 'react';
import { AppLayout } from '../layouts/AppLayout';
import { Modal } from '../components/Modal';
import { app } from '../config/firebase';
import {
  currentMonth, downloadText, getDuesStatement, getPlatformLedger, printStatement, settleDues, type PlatformLedger,
} from '../lib/platformDues';

const money = (n: number) => `₹${n.toFixed(2)}`;

/**
 * Platform charges per restaurant and month (TODO B4): collected online
 * through Route, owed by the restaurant on cash/card/staff/POS orders, what
 * was settled, and what is still owed. "Mark settled" records a payment from
 * the restaurant; "Statement" downloads the month's lines as CSV, "PDF"
 * opens the same as a printable page (Print, then Save as PDF).
 */
type SettleTarget = { rid: string; name: string; amount: number };

export const PlatformChargesPage = () => {
  const [month, setMonth] = useState(currentMonth());
  const [ledger, setLedger] = useState<PlatformLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [settleTarget, setSettleTarget] = useState<SettleTarget | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLedger(await getPlatformLedger(app, month));
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't load the platform charges: ${(err as Error).message}` });
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  const openSettle = (rid: string, name: string, amount: number) => {
    setNote('');
    setSettleTarget({ rid, name, amount });
  };

  const confirmSettle = async () => {
    if (!settleTarget) return;
    const { rid, name } = settleTarget;
    setBusy(rid);
    setMessage(null);
    try {
      const r = await settleDues(app, rid, month, note.trim());
      setSettleTarget(null);
      setMessage({ tone: 'ok', text: `Settled ${money(r.amount)} (${r.count} orders) for ${name || rid}.` });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't settle: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const statement = async (rid: string, as: 'csv' | 'pdf' = 'csv') => {
    setBusy(rid);
    try {
      const s = await getDuesStatement(app, rid, month);
      if (as === 'pdf') printStatement(s.csv, `platform-charges-${rid}-${month}`);
      else downloadText(`platform-charges-${rid}-${month}.csv`, s.csv);
    } catch (err) {
      setMessage({ tone: 'error', text: `Couldn't make the statement: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const rows = ledger?.rows ?? [];
  const nameOf = (rid: string) => rows.find((r) => r.rid === rid)?.name || rid;
  const total = (k: 'collected' | 'owed' | 'settled' | 'balance') => rows.reduce((s, r) => s + r[k], 0);
  const muted = { color: '#94a3b8' };
  const field = { width: '100%', padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };

  return (
    <AppLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div style={{
          background: 'linear-gradient(135deg, #a855f7 0%, #ec4899 50%, #f97316 100%)',
          borderRadius: '1.5rem',
          padding: '2rem',
          color: 'white',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          animation: 'slideInUp 0.6s ease',
        }}>
          <h1 style={{ fontSize: '2.25rem', fontWeight: 900 }}>Platform charges</h1>
          <p style={{ color: 'rgba(255,255,255,0.9)', marginTop: '0.5rem', maxWidth: 760 }}>
            Collected: OrderIn&apos;s share of online payments, kept automatically through Razorpay Route.
            Owed: the charge on cash, card, staff and POS orders, where the restaurant received the whole bill.
          </p>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <label className="pc-month" htmlFor="pc-month">
            <span>Month</span>
            <input id="pc-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>
          {message && (
            <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#34d399' }}>
              {message.text}
            </p>
          )}
          {loading ? <p style={muted}>Loading…</p> : (
            <table className="table pc-table">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th className="pc-num">Collected online</th>
                  <th className="pc-num">Owed (counter)</th>
                  <th className="pc-num">Settled</th>
                  <th className="pc-num">Still owed</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: 'center', ...muted }}>No platform charges for this month.</td></tr>
                )}
                {rows.map((r) => {
                  const due = r.balance - r.beingDeducted;
                  const settledInFull = r.balance <= 0 && r.settled > 0;
                  return (
                    <tr key={r.rid}>
                      <td data-label="Restaurant" className="pc-name">{r.name || r.rid}</td>
                      <td data-label="Collected online" className="pc-num">{money(r.collected)} <small style={muted}>({r.collectedOrders})</small></td>
                      <td data-label="Owed (counter)" className="pc-num">{money(r.owed)} <small style={muted}>({r.owedOrders})</small></td>
                      <td data-label="Settled" className="pc-num">{money(r.settled)}</td>
                      <td data-label="Still owed" className="pc-num" style={{ fontWeight: 700 }}>
                        {settledInFull ? <span style={{ color: '#34d399' }}>Settled ✓</span> : money(r.balance)}
                        {r.beingDeducted > 0 && <small style={{ display: 'block', ...muted }}>{money(r.beingDeducted)} being kept from online payouts</small>}
                      </td>
                      <td className="pc-actions">
                        <div className="pc-actions-row">
                        <button type="button" className="btn btn-secondary btn-sm" disabled={busy === r.rid || r.owedOrders === 0} onClick={() => void statement(r.rid)}>Statement (CSV)</button>
                        <button type="button" className="btn btn-secondary btn-sm" disabled={busy === r.rid || r.owedOrders === 0} onClick={() => void statement(r.rid, 'pdf')}>PDF</button>
                        {!settledInFull && (
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.rid || due <= 0} onClick={() => openSettle(r.rid, r.name, due)}>Mark settled</button>
                        )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td data-label="Total" className="pc-name" style={{ fontWeight: 700 }}>Total</td>
                    <td data-label="Collected online" className="pc-num">{money(total('collected'))}</td>
                    <td data-label="Owed (counter)" className="pc-num">{money(total('owed'))}</td>
                    <td data-label="Settled" className="pc-num">{money(total('settled'))}</td>
                    <td data-label="Still owed" className="pc-num" style={{ fontWeight: 700 }}>{money(total('balance'))}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>

        {(ledger?.settlements?.length ?? 0) > 0 && (
          <div className="card">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#f1f5f9', marginBottom: '0.75rem' }}>Settlements this month</h2>
            <ul style={{ color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {ledger!.settlements.map((s) => (
                <li key={s.id}>
                  {String(s.at).slice(0, 10)} · {nameOf(s.rid)} · {money(s.amount)} ({s.count} orders) ·{' '}
                  {s.method === 'route_deduction' ? 'kept from an online payout' : 'marked received'}{s.note ? ` · ${s.note}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <Modal isOpen={settleTarget !== null} onClose={() => setSettleTarget(null)} title="Mark as settled">
        {settleTarget && (
          <form
            onSubmit={(e) => { e.preventDefault(); void confirmSettle(); }}
            style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', padding: '1.25rem' }}
          >
            <p style={muted}>Record that {settleTarget.name || settleTarget.rid} paid what it owes for this month.</p>
            <label htmlFor="pc-settle-amount" style={{ color: '#e2e8f0', fontWeight: 600, fontSize: '0.875rem' }}>Amount received</label>
            <input id="pc-settle-amount" readOnly value={money(settleTarget.amount)} style={field} />
            <label htmlFor="pc-settle-month" style={{ color: '#e2e8f0', fontWeight: 600, fontSize: '0.875rem' }}>For month</label>
            <input id="pc-settle-month" readOnly value={month} style={field} />
            <label htmlFor="pc-settle-note" style={{ color: '#e2e8f0', fontWeight: 600, fontSize: '0.875rem' }}>Note (payment reference, optional)</label>
            <input id="pc-settle-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. UPI ref 1234" style={field} />
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setSettleTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy === settleTarget.rid}>
                {busy === settleTarget.rid ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </AppLayout>
  );
};
