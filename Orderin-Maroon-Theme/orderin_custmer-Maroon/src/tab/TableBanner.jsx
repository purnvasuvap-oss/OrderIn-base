// "You are at Table 5. Change?" on the menu, for a pay-later tab.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { readTab, onTabChange, onPostpaidTab, clearTab } from "./tabSession";
import "./Tab.css";

export default function TableBanner() {
  const navigate = useNavigate();
  const [tab, setTab] = useState(readTab);
  const [changing, setChanging] = useState(false);
  useEffect(() => onTabChange(() => setTab(readTab())), []);
  if (!onPostpaidTab(tab)) return null;
  return (
    <div className="tab-banner" role="region" aria-label="Your table">
      {changing ? (
        <span>
          Scan the QR code on your new table.{" "}
          <button type="button" className="tab-link" onClick={() => { clearTab(); setChanging(false); }}>Leave this table</button>{" "}
          <button type="button" className="tab-link" onClick={() => setChanging(false)}>Stay</button>
        </span>
      ) : (
        <span>
          You are at <strong>Table {tab.tableNo}</strong>.{" "}
          <button type="button" className="tab-link" onClick={() => setChanging(true)}>Change?</button>
        </span>
      )}
      <button type="button" className="tab-banner__open" onClick={() => navigate("/tab")}>My tab</button>
    </div>
  );
}
