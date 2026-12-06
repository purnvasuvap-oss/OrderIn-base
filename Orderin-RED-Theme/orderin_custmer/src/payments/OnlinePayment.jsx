import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTableNumber } from "../hooks/useTableNumber";
import { useCart } from "../context/CartContext";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { serverOrdersEnabled } from "../utils/serverOrders";
import { X } from "lucide-react";
import "./OnlinePayment.css";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";

// Payment page (admin app). Override per build with VITE_ADMIN_PAY_URL.
const ADMIN_PAY_URL = import.meta.env.VITE_ADMIN_PAY_URL || 'https://orderin-admin.web.app/pay';

const idsMatch = (left, right) => String(left) === String(right);

function OnlinePayment() {
  const iframeRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { getPathWithTable } = useTableNumber();
  const { markPaymentSuccessful } = useCart();
  const [orderId, setOrderId] = useState(null);
  const [paymentData, setPaymentData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [debugMode, setDebugMode] = useState(true);
  const [iframeUrl, setIframeUrl] = useState(ADMIN_PAY_URL);

  useEffect(() => {
    // This useEffect ONLY handles initialization
    const sessionOrderId = sessionStorage.getItem('pendingOrderId');
    const localOrderId = localStorage.getItem('orderin_onlinepayment_orderId');
    const sessionPaymentData = sessionStorage.getItem('paymentData');
    const localPaymentData = localStorage.getItem('orderin_paymentData');
    
    if (debugMode) {
      console.log('=== OnlinePayment Component Mounted ===');
      console.log('Location:', location.pathname, location.search);
      console.log('sessionStorage pendingOrderId:', sessionOrderId);
      console.log('localStorage orderin_onlinepayment_orderId:', localOrderId);
      console.log('sessionStorage paymentData:', sessionPaymentData);
      console.log('localStorage orderin_paymentData:', localPaymentData);
    }
    
    const foundOrderId = sessionOrderId || localOrderId;
    const foundPaymentData = sessionPaymentData 
      ? JSON.parse(sessionPaymentData) 
      : (localPaymentData ? JSON.parse(localPaymentData) : null);
    
    if (!foundOrderId) {
      console.error('ERROR: No order ID found in storage!');
      setIsLoading(false);
      return;
    }
    
    if (debugMode) {
      console.log('Found order ID:', foundOrderId);
      console.log('Found payment data:', foundPaymentData);
    }
    
    setOrderId(foundOrderId);
    setPaymentData(foundPaymentData);
    
    // Build URL with query parameters if payment data exists
    if (foundPaymentData) {
      const params = new URLSearchParams();
      params.append('orderId', foundPaymentData.orderId || '');
      params.append('subtotal', foundPaymentData.subtotal || '0');
      params.append('taxes', foundPaymentData.taxes || '0');
      params.append('total', foundPaymentData.total || '0');
      // Bill lines so the payment page can show the real breakdown.
      if (Array.isArray(foundPaymentData.bill?.lines)) {
        params.append('bill', JSON.stringify(foundPaymentData.bill.lines.map(({ label, amount, code }) => ({ code, label, amount }))));
      }
      params.append('useProvidedTax', foundPaymentData.useProvidedTax ? 'true' : 'false');
      params.append('restaurantId', foundPaymentData.restaurantId || '');
      params.append('restaurantName', foundPaymentData.restaurantName || '');
      params.append('bankConfigured', foundPaymentData.bankConfigured ? '1' : '');
      params.append('customerPhone', foundPaymentData.customerPhone || '');
      
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const baseUrl = isLocalhost ? 'http://localhost:5173/pay' : ADMIN_PAY_URL;
      
      const urlWithParams = `${baseUrl}?${params.toString()}`;
      console.log('iframe URL with params:', urlWithParams);
      console.log('Sending to embedded page - Taxes:', foundPaymentData.taxes);
      setIframeUrl(urlWithParams);
    }
    
    setIsLoading(false);
  }, []); // Empty dependency array - run only once on mount

  // Separate effect for message handling
  useEffect(() => {
    if (!orderId) return;

    const handleMessage = async (event) => {
      // Only trust messages from the payment iframe this page loaded, sent from
      // that iframe's own origin. Anything else (another tab or window, a
      // browser extension, a postMessage typed into the console) is ignored.
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      let expectedOrigin;
      try {
        expectedOrigin = new URL(frame.src, window.location.href).origin;
      } catch {
        return;
      }
      if (event.origin !== expectedOrigin) return;
      console.log('[OnlinePayment] Message from origin:', event.origin);
      
      // Handle payment method selection (UPI/CARD/NET BANKING/WALLET)
      if (event.data && event.data.type === "PAYMENT_METHOD_SELECTED") {
        const paymentMethod = event.data.paymentMethod;
        console.log('[OnlinePayment] Payment method selected:', paymentMethod);
        
        // Update Firestore order with the selected payment method
        try {
          const user = JSON.parse(localStorage.getItem('user'));
          // Server mode: the server records the method once Razorpay confirms the payment.
          if (user && user.phone && !serverOrdersEnabled()) {
            const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", user.phone);
            const customerSnap = await getDoc(customerRef);
            
            if (customerSnap.exists()) {
              const data = customerSnap.data();
              const pastOrders = Array.isArray(data.pastOrders) ? data.pastOrders : [];
              
              // Find and update the order with matching ID
              const updatedOrders = pastOrders.map(ord => 
                idsMatch(ord.id, orderId)
                  ? { ...ord, OnlinePayMethod: paymentMethod }
                  : ord
              );
              
              await setDoc(customerRef, { pastOrders: updatedOrders }, { merge: true });
              console.log('[OnlinePayment] Order updated with OnlinePayMethod:', paymentMethod);
            }
          }
        } catch (err) {
          console.error('[OnlinePayment] Error updating payment method:', err);
        }
      }
      
      // Handle payment success
      if (event.data && event.data.type === "PAYMENT_SUCCESS") {
        console.log("[OnlinePayment] Payment success received");
        markPaymentSuccessful(orderId, {
          paymentMethod: 'Online',
          PaymentMethod: 'Online',
          OnlinePayMethod: event.data.paymentMethod || event.data.razorpayMethod || 'Online',
          razorpayPaymentId: event.data.razorpayPaymentId,
          razorpayOrderId: event.data.razorpayOrderId || event.data.transactionId,
          razorpaySignature: event.data.razorpaySignature,
          razorpayMethod: event.data.razorpayMethod,
          razorpayStatus: event.data.razorpayStatus || 'captured',
          razorpayAmount: event.data.razorpayAmount,
          razorpayCurrency: event.data.razorpayCurrency,
          razorpaySettlementId: event.data.razorpaySettlementId,
          razorpaySettlementStatus: event.data.razorpaySettlementStatus,
          razorpaySettlementAmount: event.data.razorpaySettlementAmount,
          razorpayAdminSettlementAmount: event.data.razorpayAdminSettlementAmount,
          razorpaySettlementUtr: event.data.razorpaySettlementUtr,
          razorpaySettlementCreatedAt: event.data.razorpaySettlementCreatedAt,
          razorpaySettlementExpectedAt: event.data.razorpaySettlementExpectedAt,
          razorpayTransferId: event.data.razorpayTransferId,
          razorpayTransferStatus: event.data.razorpayTransferStatus,
          razorpayTransferSettlementId: event.data.razorpayTransferSettlementId,
          razorpayTransferSettlementStatus: event.data.razorpayTransferSettlementStatus,
          razorpayTransferSettlementCreatedAt: event.data.razorpayTransferSettlementCreatedAt,
          razorpayTransferSettlementExpectedAt: event.data.razorpayTransferSettlementExpectedAt,
          razorpayTransferSettlementUtr: event.data.razorpayTransferSettlementUtr,
          razorpayTransferRecipient: event.data.razorpayTransferRecipient,
          razorpayTransferAmount: event.data.razorpayTransferAmount,
          razorpayTransferCurrency: event.data.razorpayTransferCurrency,
        });
        sessionStorage.removeItem('pendingOrderId');
        localStorage.removeItem('orderin_onlinepayment_orderId');
        sessionStorage.removeItem('paymentData');
        localStorage.removeItem('orderin_paymentData');
        setTimeout(() => navigate(getPathWithTable("/payment-success")), 300);
      }
      // Handle payment cancellation
      else if (event.data && event.data.type === "PAYMENT_CANCELLED") {
        console.log("[OnlinePayment] Payment cancelled");
        sessionStorage.removeItem('pendingOrderId');
        localStorage.removeItem('orderin_onlinepayment_orderId');
        sessionStorage.removeItem('paymentData');
        localStorage.removeItem('orderin_paymentData');
        setTimeout(() => navigate(getPathWithTable("/payments")), 300);
      }
      // Handle payment error
      else if (event.data && event.data.type === "PAYMENT_ERROR") {
        console.error("[OnlinePayment] Payment error:", event.data.message);
        sessionStorage.removeItem('pendingOrderId');
        localStorage.removeItem('orderin_onlinepayment_orderId');
        sessionStorage.removeItem('paymentData');
        localStorage.removeItem('orderin_paymentData');
        setTimeout(() => navigate(getPathWithTable("/payments")), 300);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [orderId, navigate, getPathWithTable, markPaymentSuccessful]);

  const handleBackClick = () => {
    console.log('[OnlinePayment] Back button clicked');
    sessionStorage.removeItem('pendingOrderId');
    localStorage.removeItem('orderin_onlinepayment_orderId');
    sessionStorage.removeItem('paymentData');
    localStorage.removeItem('orderin_paymentData');
    navigate(getPathWithTable("/payments"));
  };

  // Show error if no order ID
  if (!isLoading && !orderId) {
    return (
      <div className="online-payment-container">
        <div style={{
          backgroundColor: "#fff3cd",
          border: "1px solid #ffc107",
          borderRadius: "8px",
          padding: "20px",
          maxWidth: "400px",
          textAlign: "center"
        }}>
          <h2>Error</h2>
          <p>No order ID found. Cannot load payment gateway.</p>
          <button 
            onClick={handleBackClick}
            style={{
              padding: "10px 20px",
              backgroundColor: "#007bff",
              color: "white",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer"
            }}
          >
            Go Back to Payments
          </button>
          {debugMode && (
            <div style={{ 
              marginTop: "20px", 
              textAlign: "left",
              fontSize: "12px",
              fontFamily: "monospace",
              backgroundColor: "#f8f9fa",
              padding: "10px",
              borderRadius: "4px"
            }}>
              <p><strong>Debug Info:</strong></p>
              <p>Location: {location.pathname}{location.search}</p>
              <p>Session pendingOrderId: {sessionStorage.getItem('pendingOrderId') || 'NOT FOUND'}</p>
              <p>Local orderin_onlinepayment_orderId: {localStorage.getItem('orderin_onlinepayment_orderId') || 'NOT FOUND'}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="online-payment-container">
        <div className="payment-loading">Loading payment gateway...</div>
      </div>
    );
  }

  return (
    <div className="online-payment-container">
      <button className="payment-back-button" onClick={handleBackClick} title="Go back to payments">
        <X size={24} />
      </button>
      <div style={{ position: "absolute", top: "20px", right: "20px", fontSize: "12px", color: "#666", zIndex: 999 }}>
        Order: {orderId}
        {paymentData && <div>Total: ₹{paymentData.total}</div>}
      </div>
      <iframe
        ref={iframeRef}
        src={iframeUrl}
        title="Online Payment Gateway"
        className="payment-iframe"
        allow="payment"
        sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation"
      />
    </div>
  );
}

export default OnlinePayment;
