// Maroon staff: pay-later tables (order-functions tabs.js).
//   Board     - every table: free, open, bill asked/made, paid, or an alert.
//   Tab       - the rounds, void a line, cancel or approve a round, settle
//               Cash/Card (markBillPaid), walkout, close.
//   Approvals - first orders, people asking to join, rounds over the limit.
//   Dining    - settings/dining: pay first or pay later, per table.
// Every change to a tab goes through the server; nothing here writes a tab.
import React, { useEffect, useMemo, useState } from "react";
import {
  subscribeTableTabs,
  subscribeTabRounds,
  subscribeDiningSettings,
  saveDiningSettings,
  tabAction,
  tabBoardState,
  tabApprovals,
} from "../../services/tableService";
import { orderFunctionError, staffServerOrdersEnabled } from "../../utils/orderFunctions";
import "./TableTabs.css";

const money = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(/\.00$/, "")}`;
const STATE_TEXT = { free: "Free", open: "Open", bill: "Bill requested", paid: "Paid", alert: "Needs attention" };
const ALERT_TEXT = {
  first_order: "First order to approve",
  over_limit: "Over the limit",
  join_request: "Someone wants to join",
  idle: "Quiet for a while",
  long_open: "Open a long time",
  auto_close_due: "Open too long: settle or walkout",
};

/** One action at a time, with the server's message on failure. */
function useAction() {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  const run = async (label, name, data, okText) => {
    setBusy(label);
    setMessage(null);
    try {
      await tabAction(name, data);
      if (okText) setMessage({ tone: "ok", text: okText });
      return true;
    } catch (err) {
      setMessage({ tone: "error", text: orderFunctionError(err) });
      return false;
    } finally {
      setBusy("");
    }
  };
  return { busy, message, run };
}

const Message = ({ message }) => (message
  ? <p className={message.tone === "error" ? "ttabs__problem" : "ttabs__ok"} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>
  : null);

export function TabDetail({ tab, onClose }) {
  const [rounds, setRounds] = useState([]);
  const { busy, message, run } = useAction();
  const sid = tab.id;
  useEffect(() => subscribeTabRounds(tab.orderIds, setRounds), [(tab.orderIds || []).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const settle = (method) => run(method, "markBillPaid", { sessionId: sid, paymentMethod: method }, `Paid by ${method}. The bill is settled.`);
  const live = (o) => o && o.voided !== true && String(o.status || "") !== "Cancelled";

  return (
    <div className="ttabs-detail__backdrop" onClick={onClose}>
      <div className="ttabs-detail" role="dialog" aria-modal="true" aria-label={`Table ${tab.tableNo} tab`} onClick={(e) => e.stopPropagation()}>
        <div className="ttabs-detail__head">
          <h3>Table {tab.tableNo} · {STATE_TEXT[tabBoardState(tab)]}</h3>
          <button type="button" className="ttabs__btn is-quiet" onClick={onClose}>Close</button>
        </div>
        <p className="ttabs__note">
          Opened by {tab.ownerName || "Guest"} · {(tab.members || []).length} at the table · {tab.rounds || 0} rounds · {money(tab.openAmount)} so far
          {tab.alert ? ` · ${ALERT_TEXT[tab.alert] || tab.alert}` : ""}
        </p>
        <Message message={message} />
        {rounds.map((o) => (
          <div key={o.id} className="ttabs-round" aria-label={`Round ${o.round}`}>
            <div className="ttabs-round__head">
              <span>Round {o.round} · {o.orderedByName || "Guest"}</span>
              <span>
                {o.tabHold && <button type="button" className="ttabs__btn" disabled={!!busy} onClick={() => run("approve", "approveRound", { sessionId: sid, orderId: o.id }, "Round sent to the kitchen.")}>Approve</button>}{" "}
                {live(o) && tab.status !== "paid" && (
                  <button type="button" className="ttabs__btn is-quiet" disabled={!!busy} onClick={() => run("cancel", "cancelTabRound", { sessionId: sid, orderId: o.id }, "Round cancelled.")}>Cancel round</button>
                )}
                {!live(o) && "Cancelled"}
              </span>
            </div>
            <ul>
              {(o.items || []).map((it, i) => (
                <li key={i} className={it.voided || !live(o) ? "is-void" : ""}>
                  <span>
                    {it.quantity} × {it.name}
                    {it.kind === "combo" && (it.combo?.items || []).map((sub, j) => (
                      <div key={j} className="combo-sub">{Number(sub.quantity) > 1 ? `${sub.quantity} × ` : ""}{sub.name}</div>
                    ))}
                  </span>
                  <span>
                    {money((Number(it.effectivePrice ?? it.price) || 0) * (Number(it.quantity) || 0))}{" "}
                    {!it.voided && live(o) && tab.status !== "paid" && (
                      <button
                        type="button"
                        className="ttabs__btn is-quiet"
                        disabled={!!busy}
                        aria-label={`Void ${it.name}`}
                        onClick={() => run("void", "cancelTabRound", { sessionId: sid, orderId: o.id, lineIndex: i, reason: "voided by staff" }, `${it.name} taken off the tab.`)}
                      >
                        Void
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="ttabs-detail__actions">
          {tab.approved !== true && <button type="button" className="ttabs__btn" disabled={!!busy} onClick={() => run("approveTab", "approveTab", { sessionId: sid }, "Table approved. Orders go to the kitchen.")}>Approve table</button>}
          {tab.status !== "paid" && (
            <>
              <button type="button" className="ttabs__btn" disabled={!!busy || !(tab.openAmount > 0)} onClick={() => settle("Cash")}>Settle: Cash</button>
              <button type="button" className="ttabs__btn" disabled={!!busy || !(tab.openAmount > 0)} onClick={() => settle("Card")}>Settle: Card</button>
              <button
                type="button"
                className="ttabs__btn is-danger"
                disabled={!!busy || !(tab.openAmount > 0)}
                onClick={() => { if (window.confirm(`Mark Table ${tab.tableNo} as a walkout? The ${money(tab.openAmount)} stays unpaid.`)) run("walkout", "markWalkout", { sessionId: sid }, "Marked as a walkout. The table is free."); }}
              >
                Walkout
              </button>
            </>
          )}
          {(tab.status === "paid" || !(tab.openAmount > 0)) && (
            <button type="button" className="ttabs__btn is-quiet" disabled={!!busy} onClick={async () => { if (await run("close", "closeSession", { sessionId: sid })) onClose(); }}>Close tab, free the table</button>
          )}
        </div>
      </div>
    </div>
  );
}

export function TabApprovals({ tabs }) {
  const items = tabApprovals(tabs);
  const { busy, message, run } = useAction();
  if (!items.length) return <p className="ttabs__note">Nothing waiting for you.</p>;
  return (
    <>
      <Message message={message} />
      <ul className="ttabs__list" aria-label="Approvals">
        {items.map((a) => (
          <li key={`${a.kind}-${a.tab.id}-${a.phone || a.orderId || ""}`}>
            {a.kind === "first_order" && (
              <>
                <span>Table {a.tab.tableNo}: first order from {a.tab.ownerName || "Guest"}</span>
                <button type="button" className="ttabs__btn" disabled={!!busy} onClick={() => run("a", "approveTab", { sessionId: a.tab.id }, `Table ${a.tab.tableNo} approved.`)}>Approve table</button>
              </>
            )}
            {a.kind === "join" && (
              <>
                <span>Table {a.tab.tableNo}: {a.name} wants to join</span>
                <span>
                  <button type="button" className="ttabs__btn" disabled={!!busy} onClick={() => run("a", "answerJoin", { sessionId: a.tab.id, phone: a.phone, accept: true }, `${a.name} joined.`)}>Let in</button>{" "}
                  <button type="button" className="ttabs__btn is-quiet" disabled={!!busy} onClick={() => run("a", "answerJoin", { sessionId: a.tab.id, phone: a.phone, accept: false })}>No</button>
                </span>
              </>
            )}
            {a.kind === "over_limit" && (
              <>
                <span>Table {a.tab.tableNo}: a round takes the tab over the limit ({money(a.tab.openAmount)})</span>
                <button type="button" className="ttabs__btn" disabled={!!busy} onClick={() => run("a", "approveRound", { sessionId: a.tab.id, orderId: a.orderId }, "Round sent to the kitchen.")}>Approve round</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function DiningMode({ dining, tables }) {
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState(null);
  const d = draft || {
    mode: dining.mode === "postpaid" ? "postpaid" : "prepaid",
    firstOrderApproval: dining.postpaid?.firstOrderApproval || "always",
    maxOpenAmount: String(dining.postpaid?.maxOpenAmount ?? 3000),
    joinApproval: dining.postpaid?.joinApproval || "owner_or_staff",
    idleAlertMinutes: String(dining.idleAlertMinutes ?? 45),
    tables: Object.fromEntries(Object.entries(dining.tables || {}).map(([k, v]) => [k, typeof v === "string" ? v : v?.mode || ""])),
  };
  const set = (patch) => setDraft({ ...d, ...patch });
  const save = async () => {
    const max = Number(d.maxOpenAmount);
    const idle = Number(d.idleAlertMinutes);
    if (!(max > 0)) { setMessage({ tone: "error", text: "Enter a limit above 0." }); return; }
    if (!(idle > 0)) { setMessage({ tone: "error", text: "Enter the minutes before a quiet-table alert." }); return; }
    try {
      await saveDiningSettings({
        mode: d.mode,
        postpaid: { firstOrderApproval: d.firstOrderApproval, maxOpenAmount: max, joinApproval: d.joinApproval },
        idleAlertMinutes: idle,
        // "" = same as most tables (the server skips it); kept so a merge clears an old choice.
        tables: Object.fromEntries(Object.entries(d.tables).map(([k, m]) => [k, { mode: m === "prepaid" || m === "postpaid" ? m : "" }])),
      });
      setDraft(null);
      setMessage({ tone: "ok", text: "Saved." });
    } catch (err) {
      setMessage({ tone: "error", text: `Couldn't save: ${err.message}` });
    }
  };
  return (
    <div className="ttabs-dining">
      <p className="ttabs__note">
        {dining.postpaidAllowed === true
          ? "OrderIn has turned on pay-later tables for you."
          : "Pay-later tables are off until OrderIn turns them on for you. Until then every table pays first."}
      </p>
      <label>Most tables
        <select value={d.mode} onChange={(e) => set({ mode: e.target.value })}>
          <option value="prepaid">Pay first</option>
          <option value="postpaid">Pay later (tab)</option>
        </select>
      </label>
      <label>First order at a table
        <select value={d.firstOrderApproval} onChange={(e) => set({ firstOrderApproval: e.target.value })}>
          <option value="always">Staff approve it</option>
          <option value="never">Goes straight to the kitchen</option>
        </select>
      </label>
      <label>Approve rounds once a tab is over (₹)
        <input type="number" min="1" value={d.maxOpenAmount} onChange={(e) => set({ maxOpenAmount: e.target.value })} />
      </label>
      <label>Who lets people join a table
        <select value={d.joinApproval} onChange={(e) => set({ joinApproval: e.target.value })}>
          <option value="owner_or_staff">The person who opened it, or staff</option>
          <option value="staff">Staff only</option>
          <option value="none">Anyone with the table&apos;s QR code</option>
        </select>
      </label>
      <label>Alert when a table is quiet for (minutes)
        <input type="number" min="1" value={d.idleAlertMinutes} onChange={(e) => set({ idleAlertMinutes: e.target.value })} />
      </label>
      {tables.length > 0 && (
        <fieldset>
          <legend>Per table (optional)</legend>
          <div className="ttabs-dining__tables">
            {tables.map((n) => (
              <label key={n}>Table {n}
                <select value={d.tables[String(n)] || ""} onChange={(e) => set({ tables: { ...d.tables, [String(n)]: e.target.value } })}>
                  <option value="">Same as most</option>
                  <option value="prepaid">Pay first</option>
                  <option value="postpaid">Pay later</option>
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Message message={message} />
      <button type="button" className="ttabs__btn" onClick={save}>Save dining mode</button>
    </div>
  );
}

/** Shown only with server orders (VITE_ORDER_API=server): tabs exist only there. */
export default function PayLaterTabs(props) {
  return staffServerOrdersEnabled() ? <PayLaterBoard {...props} /> : null;
}

export function PayLaterBoard({ tables = [] }) {
  const [tabs, setTabs] = useState([]);
  const [dining, setDining] = useState({});
  const [view, setView] = useState("board");
  const [openId, setOpenId] = useState(null);
  useEffect(() => subscribeTableTabs(setTabs), []);
  useEffect(() => subscribeDiningSettings(setDining), []);

  const tableNos = useMemo(() => {
    const nums = new Set((tables || []).map((t) => String(t.num ?? t.id)).filter(Boolean));
    for (const t of tabs) nums.add(String(t.tableNo));
    return [...nums].sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b));
  }, [tables, tabs]);
  const tabByTable = useMemo(() => Object.fromEntries(tabs.map((t) => [String(t.tableNo), t])), [tabs]);
  const approvals = tabApprovals(tabs).length;
  const openTab = tabs.find((t) => t.id === openId) || null;

  return (
    <section className="ttabs" aria-labelledby="ttabs-title">
      <h2 id="ttabs-title">Pay-later tables</h2>
      <div className="ttabs__views" role="tablist">
        <button type="button" role="tab" aria-selected={view === "board"} onClick={() => setView("board")}>Tables</button>
        <button type="button" role="tab" aria-selected={view === "approvals"} onClick={() => setView("approvals")}>Approvals{approvals ? ` (${approvals})` : ""}</button>
        <button type="button" role="tab" aria-selected={view === "dining"} onClick={() => setView("dining")}>Dining mode</button>
      </div>
      {view === "board" && (
        <div className="ttabs__grid" aria-label="Tables board">
          {tableNos.map((n) => {
            const tab = tabByTable[n];
            const state = tabBoardState(tab);
            return (
              <button
                key={n}
                type="button"
                className={`ttabs__tile is-${state}`}
                disabled={!tab}
                onClick={() => tab && setOpenId(tab.id)}
                aria-label={`Table ${n}: ${STATE_TEXT[state]}`}
              >
                <strong>Table {n}</strong>
                <span className="ttabs__state">{STATE_TEXT[state]}</span>
                {tab && <span className="ttabs__meta">{tab.ownerName || "Guest"} · {tab.rounds || 0} rounds · {money(tab.openAmount)}</span>}
                {tab?.alert && <span className="ttabs__meta">{ALERT_TEXT[tab.alert] || tab.alert}</span>}
              </button>
            );
          })}
        </div>
      )}
      {view === "approvals" && <TabApprovals tabs={tabs} />}
      {view === "dining" && <DiningMode dining={dining} tables={tableNos} />}
      {openTab && <TabDetail tab={openTab} onClose={() => setOpenId(null)} />}
    </section>
  );
}
