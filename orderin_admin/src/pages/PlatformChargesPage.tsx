import { useCallback, useEffect, useState } from 'react';
import { AppLayout } from '../layouts/AppLayout';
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
export const PlatformChargesPage = () => {
  const [month, setMonth] = useState(currentMonth());
  const [ledger, setLedger] = useState<PlatformLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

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

  const settle = async (rid: string, name: string, balance: number) => {
    const note = window.prompt(`Mark ${money(balance)} from ${name || rid} as received for ${month}? Add a note (payment reference), or leave empty.`, '');
    if (note === null) return;
    setBusy(rid);
    setMessage(null);
    try {
      const r = await settleDues(app, rid, month, note);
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

  const cell = { padding: '0.5rem 0.75rem', borderBottom: '1px solid rgba(148,163,184,0.15)', textAlign: 'right' as const };
  const head = { ...cell, color: '#94a3b8', fontWeight: 600, fontSize: '0.8rem' };
  const rows = ledger?.rows ?? [];
  const total = (k: 'collected' | 'owed' | 'settled' | 'balance') => rows.reduce((s, r) => s + r[k], 0);

  return (
    <AppLayout>
      <div style={{ padding: '1.5rem', color: '#e2e8f0' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.25rem' }}>Platform charges</h1>
        <p style={{ color: '#94a3b8', marginBottom: '1rem', maxWidth: 760 }}>
          Collected: OrderIn&apos;s share of online payments, kept automatically through Razorpay Route.
          Owed: the charge on cash, card, staff and POS orders, where the restaurant received the whole bill.
        </p>
        <label style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
          Month
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
            style={{ padding: '0.4rem', borderRadius: '0.5rem', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0', border: '1px solid rgba(148,163,184,0.4)' }} />
        </label>
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} style={{ color: message.tone === 'error' ? '#f87171' : '#34d399', marginBottom: '0.75rem' }}>
            {message.text}
          </p>
        )}
        {loading ? <p style={{ color: '#94a3b8' }}>Loading…</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...head, textAlign: 'left' }}>Restaurant</th>
                <th style={head}>Collected online</th>
                <th style={head}>Owed (counter)</th>
                <th style={head}>Settled</th>
                <th style={head}>Still owed</th>
                <th style={head}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={6} style={{ ...cell, textAlign: 'center', color: '#94a3b8' }}>No platform charges for this month.</td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.rid}>
                  <td style={{ ...cell, textAlign: 'left' }}>{r.name || r.rid}</td>
                  <td style={cell}>{money(r.collected)} <small style={{ color: '#94a3b8' }}>({r.collectedOrders})</small></td>
                  <td style={cell}>{money(r.owed)} <small style={{ color: '#94a3b8' }}>({r.owedOrders})</small></td>
                  <td style={cell}>{money(r.settled)}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>
                    {money(r.balance)}
                    {r.beingDeducted > 0 && <small style={{ display: 'block', color: '#94a3b8' }}>{money(r.beingDeducted)} being kept from online payouts</small>}
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn-secondary" disabled={busy === r.rid || r.owedOrders === 0} onClick={() => void statement(r.rid)}>Statement (CSV)</button>{' '}
                    <button type="button" className="btn-secondary" disabled={busy === r.rid || r.owedOrders === 0} onClick={() => void statement(r.rid, 'pdf')}>PDF</button>{' '}
                    <button type="button" className="btn-primary" disabled={busy === r.rid || r.balance - r.beingDeducted <= 0} onClick={() => void settle(r.rid, r.name, r.balance - r.beingDeducted)}>Mark settled</button>
                  </td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td style={{ ...cell, textAlign: 'left', fontWeight: 700 }}>Total</td>
                  <td style={cell}>{money(total('collected'))}</td>
                  <td style={cell}>{money(total('owed'))}</td>
                  <td style={cell}>{money(total('settled'))}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{money(total('balance'))}</td>
                  <td style={cell} />
                </tr>
              </tfoot>
            )}
          </table>
        )}
        {(ledger?.settlements?.length ?? 0) > 0 && (
          <>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 600, margin: '1.5rem 0 0.5rem' }}>Settlements this month</h2>
            <ul style={{ color: '#cbd5e1' }}>
              {ledger!.settlements.map((s) => (
                <li key={s.id}>
                  {String(s.at).slice(0, 10)} · {s.rid} · {money(s.amount)} ({s.count} orders) ·{' '}
                  {s.method === 'route_deduction' ? 'kept from an online payout' : 'marked received'}{s.note ? ` · ${s.note}` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </AppLayout>
  );
};
