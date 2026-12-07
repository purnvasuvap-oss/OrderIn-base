// Maroon pay-later tables: waiting to join a table someone already opened.
// Same look as the order waiting screen (payments/AwaitingConfirmation).
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Clock, XCircle, ChevronLeft } from "lucide-react";
import { readTab, openOrJoinTable, clearTab } from "./tabSession";
import { safeGetUser } from "../utils/userStorage";
import "../payments/AwaitingConfirmation.css";

const CHECK_EVERY_MS = 5000;

export default function JoinTab() {
  const navigate = useNavigate();
  const [tab, setTab] = useState(readTab);

  useEffect(() => {
    if (tab?.status === "member") { navigate("/tab", { replace: true }); return undefined; }
    if (tab?.status !== "waiting" || !tab.retry) return undefined;
    const timer = setInterval(async () => {
      try {
        setTab(await openOrJoinTable({ ...tab.retry, name: safeGetUser()?.username || "" }));
      } catch { /* try again on the next tick */ }
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [tab, navigate]);

  const leave = () => { clearTab(); navigate("/menu", { replace: true }); };
  const refused = tab?.status === "refused";

  return (
    <div className="awaiting-confirmation-container">
      <div className="awaiting-confirmation-card">
        <div className="awaiting-header">
          <button className="awaiting-back-btn" onClick={leave} aria-label="Go back"><ChevronLeft size={22} /></button>
        </div>
        {refused ? (
          <div className="awaiting-status">
            <div className="awaiting-icon-check"><XCircle size={48} color="#B83A3A" /></div>
            <h2 className="awaiting-title">You weren&apos;t added to this table</h2>
            <p className="awaiting-description">Please ask the staff for help, or order at another table.</p>
            <button className="awaiting-modal-btn" onClick={leave}>Back to the menu</button>
          </div>
        ) : (
          <div className="awaiting-status awaiting-waiting">
            <div className="awaiting-spinner"><Clock size={48} color="#F2BB46" /></div>
            <h2 className="awaiting-title">Joining Table {tab?.tableNo || ""}</h2>
            <p className="awaiting-description">
              {tab?.ownerName ? `${tab.ownerName} opened this table.` : "Someone already opened this table."} We asked them (or the staff) to let you in.
            </p>
            <div className="awaiting-progress-bar"><div className="awaiting-progress-fill" style={{ width: "60%" }} /></div>
          </div>
        )}
      </div>
    </div>
  );
}
