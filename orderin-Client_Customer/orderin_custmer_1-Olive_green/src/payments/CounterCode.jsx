import React, { useState, useEffect } from "react";
import { ChevronLeft, CreditCard, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useTableNumber } from "../hooks/useTableNumber";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { app, db } from "../firebaseConfig";
import { serverOrdersEnabled, confirmCounterCodeOnServer } from "../utils/serverOrders";
import { safeDeleteUnpaidOrders } from "../utils/orderCleanupUtils";
import "./CounterCode.css";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import notify from "../utils/notify";

const idsMatch = (left, right) => String(left) === String(right);

function CounterCode({ onBackClick }) {
  const [counterCode, setCounterCode] = useState(["", "", "", ""]);
  const [isVerifying, setIsVerifying] = useState(false);
  const isVerifyingRef = React.useRef(false);
  // Shown under the boxes until the next digit is typed (a toast was gone in 3 s).
  const [codeError, setCodeError] = useState("");
  const [restoredOrderId, setRestoredOrderId] = useState(null); // For displaying restored order ID
  const navigate = useNavigate();
  const { getPathWithTable } = useTableNumber();
  const { markPaymentSuccessful, orderHistory } = useCart();

  // Restore counter code page state from localStorage on mount
  useEffect(() => {
    const savedOrderId = localStorage.getItem('orderin_countercode_orderId');
    const savedPaymentMethod = localStorage.getItem('orderin_countercode_paymentMethod');
    if (savedOrderId && savedPaymentMethod) {
      console.log('Restored counter code page state: orderId=', savedOrderId, 'method=', savedPaymentMethod);
      setRestoredOrderId(savedOrderId);
      // Also store in sessionStorage for use in handleSubmit
      sessionStorage.setItem('pendingOrderId', savedOrderId);
    }
  }, []);

  // Fallback onBackClick: navigate back and clean up unpaid orders from Firestore
  const handleBackClick = async () => {
    // Step 1: Delete the unpaid order this page was showing (and only that
    // one) from Firestore BEFORE navigating back. Passing no orderId would
    // delete every unpaid order the user has — including any other
    // legitimate pending orders from a different table/session.
    try {
      const user = JSON.parse(localStorage.getItem("user"));
      const pendingOrderId =
        sessionStorage.getItem('pendingOrderId') ||
        localStorage.getItem('orderin_countercode_orderId') ||
        restoredOrderId ||
        orderHistory[orderHistory.length - 1]?.id ||
        null;
      if (user && user.phone && pendingOrderId) {
        await safeDeleteUnpaidOrders(user.phone, pendingOrderId);
      }
    } catch (err) {
      console.error('Error during order cleanup on back navigation:', err);
      // Continue navigation anyway - don't let cleanup errors block back button
    }

    // Step 2: Clear session storage
    sessionStorage.removeItem('pendingOrderId');
    sessionStorage.removeItem('pendingOrderForFirestore');
    localStorage.removeItem('orderin_countercode_orderId');
    localStorage.removeItem('orderin_countercode_paymentMethod');

    // Step 3: Navigate back
    if (onBackClick) {
      onBackClick();
    } else {
      navigate(getPathWithTable('/cart'));
    }
  };

  const focusCodeInput = (index) => {
    const input = document.getElementById(`code-${index}`);
    if (input) input.focus();
  };

  // Wrong code: empty the 4 boxes and put the cursor back in the first one.
  const clearCodeBoxes = () => {
    setCounterCode(["", "", "", ""]);
    focusCodeInput(0);
  };

  const fillCodeFromIndex = (index, value) => {
    const digits = value.replace(/\D/g, '').slice(0, 4 - index).split('');
    if (!digits.length) return;

    const newCode = [...counterCode];
    digits.forEach((digit, offset) => {
      newCode[index + offset] = digit;
    });
    setCounterCode(newCode);
    focusCodeInput(Math.min(index + digits.length, 3));
  };

  const handleChange = (index, value) => {
    if (codeError) setCodeError("");
    const digit = value.replace(/\D/g, '').slice(-1);
    const newCode = [...counterCode];
    newCode[index] = digit;
    setCounterCode(newCode);

    // Auto-focus next input when a digit is entered
    if (digit && index < 3) {
      focusCodeInput(index + 1);
    }
    // Handle backspace on mobile (when field becomes empty after having value)
    else if (!digit && index > 0 && counterCode[index] !== '') {
      // Previous field had value, now it's empty - move back
      const newCodeBk = [...counterCode];
      newCodeBk[index - 1] = '';
      setCounterCode(newCodeBk);
      focusCodeInput(index - 1);
    }
  };

  const handlePaste = (index, e) => {
    e.preventDefault();
    fillCodeFromIndex(index, e.clipboardData.getData('text'));
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      const newCode = [...counterCode];
      
      // If current cell has value, clear it
      if (newCode[index]) {
        e.preventDefault();
        newCode[index] = '';
        setCounterCode(newCode);
      } else if (index > 0) {
        // If current cell is empty, go to previous cell and clear it
        e.preventDefault();
        newCode[index - 1] = '';
        setCounterCode(newCode);
        focusCodeInput(index - 1);
      }
    }
  };

  // Verify is disabled while the server checks the code (no double submits).
  const handleSubmit = async () => {
    if (isVerifyingRef.current) return;
    isVerifyingRef.current = true;
    setIsVerifying(true);
    setCodeError("");
    try {
      await verifyCode();
    } finally {
      isVerifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  const verifyCode = async () => {
    const fullCode = counterCode.join("").trim();
    // Prefer pendingOrderId stored in sessionStorage (set by Payments) to avoid race issues
    const pendingOrderId = sessionStorage.getItem('pendingOrderId');
    const latestOrder = orderHistory[orderHistory.length - 1];
    const orderIdToCheck = pendingOrderId || latestOrder?.id;

    if (!orderIdToCheck) {
      notify("No order found to verify");
      return;
    }

    try {
      const user = JSON.parse(localStorage.getItem("user"));
      if (!user || !user.phone) {
        notify("User not logged in");
        return;
      }
      const phoneNumber = user.phone;

      if (serverOrdersEnabled()) {
        // The server checks the code (the diner's phone never knows it) and marks the order paid.
        try {
          await confirmCounterCodeOnServer({ app, rid: APP_RESTAURANT_ID, orderId: orderIdToCheck, code: fullCode });
        } catch (err) {
          setCodeError(err?.message || "Could not check the code. Please try again.");
          clearCodeBoxes();
          return;
        }
        sessionStorage.removeItem('pendingOrderId');
        sessionStorage.removeItem('pendingVerificationCode');
        localStorage.removeItem('pendingVerificationCode');
        markPaymentSuccessful(orderIdToCheck);
        navigate(getPathWithTable('/payment-success'));
        return;
      }

      const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", phoneNumber);
      const customerSnap = await getDoc(customerRef);
      if (!customerSnap.exists()) {
        notify("Customer record not found");
        return;
      }

      const data = customerSnap.data();
      console.log('CounterCode: pastOrders length:', Array.isArray(data.pastOrders) ? data.pastOrders.length : 0);
      const pastOrders = Array.isArray(data.pastOrders) ? data.pastOrders : [];

      // Find the current order in Firestore by the resolved id
      const firestoreOrder = pastOrders.find(o => idsMatch(o.id, orderIdToCheck));
      console.log('CounterCode: resolved firestoreOrder for id', orderIdToCheck, firestoreOrder);
      if (!firestoreOrder) {
        notify("Order not found in records");
        return;
      }

      // Extract verification code robustly (support different key names/formats)
      const extractVerificationCode = (orderObj) => {
        if (!orderObj || typeof orderObj !== 'object') return '';
        const directKeys = ['verificationCode', 'verification_code', 'verification', 'verificationcode', 'code', 'otp'];
        for (const k of directKeys) {
          if (k in orderObj && orderObj[k] != null && orderObj[k] !== '') return orderObj[k];
        }
        // fallback: any key matching verif|code|otp
        for (const k of Object.keys(orderObj)) {
          if (/verif|code|otp/i.test(k) && orderObj[k] != null && orderObj[k] !== '') return orderObj[k];
        }
        // nested search (one level)
        for (const k of Object.keys(orderObj)) {
          const val = orderObj[k];
          if (val && typeof val === 'object') {
            for (const kk of Object.keys(val)) {
              if (/verif|code|otp/i.test(kk) && val[kk] != null && val[kk] !== '') return val[kk];
            }
          }
        }
        return '';
      };

      // First, check if a pending verification code was recently generated and saved in sessionStorage/localStorage
      const pendingFromSession = sessionStorage.getItem('pendingVerificationCode');
      const pendingFromLocal = localStorage.getItem('pendingVerificationCode');
      if (pendingFromSession || pendingFromLocal) {
      }

      const storedCode = extractVerificationCode(firestoreOrder).toString();
      const normalize = (s) => (s || "").toString().trim().replace(/\D/g, '');
      const enteredNorm = normalize(fullCode);
      const storedNorm = normalize(storedCode);


      // If we have a pending verification code in sessionStorage, prefer that as the expected value
      const pendingExpected = (pendingFromSession || pendingFromLocal || '').toString().trim().replace(/\D/g, '');
      if (pendingExpected) {
      }

      const expectedToCompare = pendingExpected || storedNorm;

      if (enteredNorm === expectedToCompare && enteredNorm.length === 4) {
        // Payment verified! Update order status from 'unpaid' to 'paid'
        try {
          const user = JSON.parse(localStorage.getItem("user"));
          if (user && user.phone) {
            const phoneNumber = user.phone;
            const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", phoneNumber);
            const customerSnap = await getDoc(customerRef);
            
            if (customerSnap.exists()) {
              const data = customerSnap.data();
              let pastOrders = Array.isArray(data.pastOrders) ? data.pastOrders : [];
              
              // Find and update the order status from 'unpaid' to 'paid'
              const orderIndex = pastOrders.findIndex(o => idsMatch(o.id, orderIdToCheck));
              if (orderIndex !== -1) {
                pastOrders[orderIndex].paymentStatus = 'paid';
                pastOrders[orderIndex].paidAt = new Date().toISOString();
                pastOrders[orderIndex].verificationCode = null; // one-time code: gone once used
                await setDoc(customerRef, { pastOrders }, { merge: true });
                console.log('Order successfully updated to paymentStatus=paid, orderId=', orderIdToCheck);
              }
            }
          }
        } catch (err) {
          console.error("Error updating order status to paid:", err);
          // Continue anyway - verification passed, user should see success page
        }

        // Clear pending id before marking success
        // DO NOT clear temp state here - let PaymentSuccess page do it for display
        sessionStorage.removeItem('pendingOrderId');
        // Also remove pending verification code after success
        sessionStorage.removeItem('pendingVerificationCode');
        localStorage.removeItem('pendingVerificationCode');
        // Also clear this page's own restore keys now that the code has been used
        localStorage.removeItem('orderin_countercode_orderId');
        localStorage.removeItem('orderin_countercode_paymentMethod');
        markPaymentSuccessful(orderIdToCheck);
        navigate(getPathWithTable('/payment-success'));
      } else {
        // Never surface the expected/stored code in a user-facing alert —
        // that would let anyone who can see the screen read out the valid
        // verification code and authorize a payment they shouldn't be able to.
        console.warn('CounterCode mismatch for order', orderIdToCheck);
        setCodeError("That code is not right. Please check with the counter and try again.");
        clearCodeBoxes();
      }
    } catch (err) {
      console.error("Error verifying counter code:", err);
      notify("Error verifying code: " + err.message);
    }
  };

  return (
    <div className="counter-code-container">
      <header className="counter-code-header">
        <button
          className="counter-back-icon"
          onClick={handleBackClick}
          aria-label="Back to cart"
        >
          <ChevronLeft size={22} />
        </button>
        <h1>Payment Verification</h1>
      </header>

      <div className="code-entry-section">
        <div className="code-entry-box">
          <div className="counter-code-badge" aria-hidden="true">
            <ShieldCheck size={32} />
          </div>

          <div className="counter-copy">
            <p className="counter-eyebrow">Counter Payment</p>
            <h2>Enter Verification Code</h2>
            <p>Ask the counter for the 4 digit code and enter it below to complete payment.</p>
          </div>

          <div className="counter-order-summary">
            <div className="counter-order-icon" aria-hidden="true">
              <CreditCard size={20} />
            </div>
            <div>
              <span>Order ID</span>
              <strong>#{restoredOrderId || orderHistory[orderHistory.length - 1]?.id || 'N/A'}</strong>
            </div>
          </div>

          <div className="digit-inputs" aria-label="Counter code input">
            {counterCode.map((digit, index) => (
              <input
                key={index}
                id={`code-${index}`}
                type="text"
                pattern="[0-9]*"
                maxLength="1"
                value={digit}
                onChange={(e) => handleChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={(e) => handlePaste(index, e)}
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                aria-label={`Counter code digit ${index + 1}`}
              />
            ))}
          </div>
          {codeError && (
            <p className="counter-code-error" role="alert">{codeError}</p>
          )}

          <p className="instruction-text">The code is used only to confirm this counter payment.</p>

          <div className="counter-actions">
            <button className="verify-button" onClick={handleSubmit} disabled={isVerifying}>
              {isVerifying ? "Verifying…" : "Verify Payment"}
            </button>
            <button className="counter-back-button" onClick={handleBackClick}>
              Back to Cart
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CounterCode;
