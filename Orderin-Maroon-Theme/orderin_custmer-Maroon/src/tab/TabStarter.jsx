// Turns a scanned table QR (?table=5&k=...) into a table tab once the diner
// is logged in. Waiting to join someone else's tab: the join screen.
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { readScan, clearScan, openOrJoinTable, onTabChange } from "./tabSession";
import { safeGetUser } from "../utils/userStorage";
import { serverOrdersEnabled } from "../utils/serverOrders";
import notify from "../utils/notify";

export default function TabStarter() {
  const location = useLocation();
  const navigate = useNavigate();
  const busy = useRef(false);

  useEffect(() => {
    const run = async () => {
      if (busy.current || !serverOrdersEnabled()) return;
      const scan = readScan();
      const user = safeGetUser();
      if (!scan || !user?.phone) return;
      busy.current = true;
      try {
        const tab = await openOrJoinTable({ table: scan.table, key: scan.key, name: user.username || user.name || "" });
        clearScan();
        if (tab?.status === "waiting" || tab?.status === "refused") navigate(`/tab/join`, { replace: true });
      } catch (err) {
        clearScan();
        notify(err?.message || "Couldn't open your table. Please scan the code again.", "error");
      } finally {
        busy.current = false;
      }
    };
    run();
    return onTabChange(run);
  }, [location.pathname, navigate]);

  return null;
}
