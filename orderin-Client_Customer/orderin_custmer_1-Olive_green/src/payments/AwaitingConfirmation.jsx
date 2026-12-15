import React from "react";
import { Clock, CheckCircle, XCircle, ChevronLeft, ShoppingBag } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { useTableNumber } from "../hooks/useTableNumber";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { useCart } from "../context/CartContext";
import { safeDeleteUnpaidOrders } from "../utils/orderCleanupUtils";
import { awaitingOrderState } from "../utils/awaitingOrder";
import "./AwaitingConfirmation.css";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";

const AWAITING_CONFIRMATION_TIMEOUT_SECONDS = 90;

function AwaitingConfirmation() {
  const navigate = useNavigate();
  const { getPathWithTable } = useTableNumber();
  const { clearCart, clearOrderTempState } = useCart();
  const [status, setStatus] = useState("waiting");
  const [orderData, setOrderData] = useState(null);
  const [waitTime, setWaitTime] = useState(0);
  const [showRejectedPopup, setShowRejectedPopup] = useState(false);
  const [showTimeoutPopup, setShowTimeoutPopup] = useState(false);
  const [busy, setBusy] = useState(false);
  const statusRef = useRef("waiting");
  const timeoutShownRef = useRef(false);

  const setStatusSafe = (next) => {
    statusRef.current = next;
    setStatus(next);
  };

  const pendingOrderId =
    sessionStorage.getItem("pendingOrderId") ||
    localStorage.getItem("orderin_awaiting_orderId") ||
    localStorage.getItem("orderin_countercode_orderId") ||
    null;

  /** Staff accepted: keep the order for the Payments page and go there. */
  const goToPayments = (order, delayMs = 0) => {
    setStatusSafe("confirmed");
    setShowTimeoutPopup(false);
    const id = order?.id || pendingOrderId;
    sessionStorage.setItem("confirmedOrderId", id);
    sessionStorage.setItem("confirmedOrderData", JSON.stringify(order));
    localStorage.setItem("orderin_confirmed_orderid", id);
    localStorage.setItem("orderin_confirmed_orderdata", JSON.stringify(order));
    setTimeout(() => navigate(getPathWithTable("/payments")), delayMs);
  };

  /** The latest copy of this order, read fresh (null if it can't be read). */
  const readOrder = async (phone) => {
    try {
      const snap = await getDoc(doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", phone));
      const pastOrders = snap.exists() && Array.isArray(snap.data().pastOrders) ? snap.data().pastOrders : [];
      return pastOrders.find((o) => String(o?.id || "") === String(pendingOrderId)) || null;
    } catch (err) {
      console.error("AwaitingConfirmation: could not read the order", err);
      return null;
    }
  };

  /**
   * Leave this page (Back, Reorder, View Cart, Cancel order). An order staff
   * already accepted is never cancelled: the diner goes on to pay for it.
   * Only an order still waiting (or rejected) is cancelled.
   */
  const leave = async (to) => {
    if (busy) return;
    setBusy(true);
    try {
      const user = (() => { try { return JSON.parse(localStorage.getItem("user")); } catch { return null; } })();
      if (user?.phone && pendingOrderId) {
        const latest = await readOrder(user.phone);
        if (awaitingOrderState(latest) === "accepted") {
          goToPayments(latest);
          return;
        }
        await safeDeleteUnpaidOrders(user.phone, pendingOrderId);
      }
    } catch (err) {
      console.error("Error cleaning up on leave:", err);
    } finally {
      setBusy(false);
    }
    // View Cart keeps the items so the diner can change them and order again.
    if (to === "/menu") clearCart();
    clearOrderTempState();
    navigate(getPathWithTable(to));
  };
  const handleBackToMenu = () => leave("/menu");
  const handleViewCart = () => leave("/cart");
  const handleKeepWaiting = () => setShowTimeoutPopup(false);

  // Show loading state while snapshot is being set up
  const [isInitialLoad, setIsInitialLoad] = useState(true);

  useEffect(() => {
    if (!pendingOrderId) {
      navigate(getPathWithTable("/menu"));
      return;
    }

    let unsubscribe;

    // After 90 s the diner is asked whether to keep waiting. The listener
    // keeps running, so a late Accept still moves them on.
    const timer = setInterval(() => {
      setWaitTime((prev) => {
        const next = prev + 1;
        if (statusRef.current === "waiting" && next >= AWAITING_CONFIRMATION_TIMEOUT_SECONDS && !timeoutShownRef.current) {
          timeoutShownRef.current = true;
          setShowTimeoutPopup(true);
        }
        return next;
      });
    }, 1000);

    const user = (() => { try { return JSON.parse(localStorage.getItem("user")); } catch { return null; } })();
    if (!user || !user.phone) {
      return () => clearInterval(timer);
    }

    const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", user.phone);

    unsubscribe = onSnapshot(customerRef, (snap) => {
      setIsInitialLoad(false);
      if (!snap.exists()) return;
      const data = snap.data();
      const pastOrders = Array.isArray(data.pastOrders) ? data.pastOrders : [];
      const currentOrder = pastOrders.find((o) => String(o.id || "") === String(pendingOrderId));
      if (!currentOrder) return;
      setOrderData(currentOrder);
      if (statusRef.current !== "waiting") return;
      const state = awaitingOrderState(currentOrder);
      if (state === "accepted") {
        clearInterval(timer);
        goToPayments(currentOrder, 2000);
      } else if (state === "rejected") {
        setStatusSafe("rejected");
        clearInterval(timer);
        setShowTimeoutPopup(false);
        setShowRejectedPopup(true);
      }
    });

    return () => {
      clearInterval(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [pendingOrderId]);

  const minutes = Math.floor(waitTime / 60);
  const seconds = waitTime % 60;
  const displayTime = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;

  return (
    <div className="awaiting-confirmation-container">
      <div className="awaiting-confirmation-card">
        <div className="awaiting-header">
          <button className="awaiting-back-btn" onClick={handleBackToMenu} disabled={busy} aria-label="Go back"><ChevronLeft size={22} /></button>
          <h1>Order Confirmation</h1>
        </div>

        {status === "waiting" && (
          <div className="awaiting-status awaiting-waiting">
            <div className="awaiting-spinner"><Clock size={48} color="#f59e0b" /></div>
            <h2>Awaiting Confirmation</h2>
            <p className="awaiting-description">
              {isInitialLoad ? "Connecting to the restaurant…" : "Please wait while the restaurant reviews your order."}
            </p>
            <div className="awaiting-timer"><Clock size={18} /><span>Waiting for <strong>{displayTime}</strong></span></div>
            {orderData && (
              <div className="awaiting-order-details">
                <p><strong>Order:</strong> #{pendingOrderId}</p>
                <p><strong>Items:</strong> {orderData.items?.length || 0} item{(orderData.items?.length || 0) === 1 ? "" : "s"}</p>
                <p><strong>Total:</strong> ₹{Number(orderData.total || orderData.totalCost || 0).toFixed(2)}</p>
              </div>
            )}
            <div className="awaiting-progress-bar">
              <div className="awaiting-progress-fill" style={{ width: `${Math.min(100, (waitTime / AWAITING_CONFIRMATION_TIMEOUT_SECONDS) * 100)}%` }} />
            </div>
          </div>
        )}

        {status === "confirmed" && (
          <div className="awaiting-status awaiting-confirmed">
            <div className="awaiting-icon-check"><CheckCircle size={48} color="#16a34a" /></div>
            <h2>Order Confirmed! 🎉</h2>
            <p className="awaiting-description">The restaurant has accepted your order. Redirecting you to select a payment method...</p>
            <div className="awaiting-redirecting">
              <div className="awaiting-dot-pulse"><span></span><span></span><span></span></div>
            </div>
          </div>
        )}
      </div>

      {showRejectedPopup && (
        <div className="awaiting-modal-overlay">
          <div className="awaiting-modal">
            <div className="awaiting-modal-icon rejected"><XCircle size={48} color="#dc2626" /></div>
            <h2>Order Not Available</h2>
            <p className="awaiting-modal-desc">
              {orderData?.rejectionReason || "Unfortunately, the restaurant is unable to fulfill your order at this time."}
            </p>
            <div className="awaiting-modal-order-info">
              <p><strong>Order #{pendingOrderId}</strong></p>
              {orderData && <p>Total: ₹{Number(orderData.total || orderData.totalCost || 0).toFixed(2)}</p>}
            </div>
            <p className="awaiting-modal-suggestion">Please try ordering different items or visit again later.</p>
            <button className="awaiting-modal-btn" onClick={handleBackToMenu} disabled={busy}><ShoppingBag size={18} /> Continue Shopping</button>
            <button className="awaiting-modal-btn-secondary" onClick={handleViewCart} disabled={busy}>View Cart</button>
          </div>
        </div>
      )}

      {showTimeoutPopup && status === "waiting" && (
        <div className="awaiting-modal-overlay">
          <div className="awaiting-modal awaiting-modal-timeout">
            <div className="awaiting-modal-icon timeout"><Clock size={48} color="#f59e0b" /></div>
            <h2>Still waiting for the restaurant</h2>
            <p className="awaiting-modal-desc">
              The restaurant hasn't accepted your order yet. You can keep waiting, or cancel the order.
            </p>
            <div className="awaiting-modal-order-info">
              <p><strong>Order #{pendingOrderId}</strong></p>
              {orderData && <p>Total: ₹{Number(orderData.total || orderData.totalCost || 0).toFixed(2)}</p>}
            </div>
            <button className="awaiting-modal-btn" onClick={handleKeepWaiting} disabled={busy}><Clock size={18} /> Keep waiting</button>
            <button className="awaiting-modal-btn-secondary" onClick={handleViewCart} disabled={busy}>{busy ? "Checking…" : "Cancel order"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AwaitingConfirmation;
