import { useSearchParams, useNavigate } from 'react-router-dom';
import { CreditCard, Package, ArrowLeft, AlertCircle, RotateCcw } from 'lucide-react';
import { useAppStore } from '../store';
import { app } from '../config/firebase';
import { confirmOnlinePaymentOnServer, createPaymentOrderOnServer, confirmWithRetry } from '../lib/onlinePayment';
import { useEffect, useState } from 'react';
import { resolveParentOrigin } from '../config/payParentOrigins';

// Types for Firebase data
interface CustomerData {
  names?: string;
  status?: string;
  phone?: string;
  [key: string]: unknown;
}

interface RestaurantData {
  Restaurant_name?: string;
  code?: string;
  // Whether the restaurant's bank details are set. The details themselves
  // live in Restaurant/{id}/private/bank and never reach this page.
  bankConfigured?: boolean;
  [key: string]: unknown;
}

interface RazorpayPaymentData {
  method?: string;
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  customer_notification: number;
  handler: (response: RazorpayPaymentData) => void;
  modal: {
    ondismiss: () => void;
  };
  prefill: {
    name: string;
    contact: string;
  };
  theme: {
    color: string;
  };
}

interface RazorpayInstance {
  open: () => void;
}

interface RazorpayConstructor {
  new (options: RazorpayOptions): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay: RazorpayConstructor;
  }
}

export const PaymentHubPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { getRestaurantById } = useAppStore();

  // States for Firebase data loading
  const [customerData, setCustomerData] = useState<CustomerData | null>(null);
  const [restaurantData, setRestaurantData] = useState<RestaurantData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('UPI');
  const [savingPayment, setSavingPayment] = useState(false);
  
  // Razorpay and Payment Error States
  const [razorpayLoaded, setRazorpayLoaded] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentRetrying, setPaymentRetrying] = useState(false);

  // Detect if embedded in iframe
  const isEmbedded = window.parent !== window;

  // Debug helper function - logs to console only (no UI display)
  const addDebugLog = (message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [PaymentHubPage] ${message}`);
  };

  // Order Information Parameters - Support both old and new naming
  const restaurantId = searchParams.get('rid') || searchParams.get('restaurantId');
  const orderId = searchParams.get('oid') || searchParams.get('orderId');
  // A table tab's bill (post-paid): the page pays the bill instead of one order.
  const billId = searchParams.get('billId') || '';
  const sessionId = searchParams.get('sessionId') || '';
  const customerPhone = searchParams.get('phone') || searchParams.get('customerPhone');
  const amount = searchParams.get('amount') || searchParams.get('total') || '0';
  
  
  // Order Details Parameters
  const taxAmount = searchParams.get('taxAmount') || searchParams.get('taxes') || '0';
  const platformFees = searchParams.get('platformFees') || '0';
  // Bill lines sent by the customer app (items, charges, taxes, platform fee...).
  const billLines = (() => {
    try {
      const parsed = JSON.parse(searchParams.get('bill') || 'null');
      return Array.isArray(parsed)
        ? parsed.filter((l) => l && l.code !== 'total' && typeof l.label === 'string' && Number.isFinite(Number(l.amount)))
        : null;
    } catch {
      return null;
    }
  })();
  const subtotal = searchParams.get('subtotal') || amount || '0';
  const costPerItem = searchParams.get('costPerItem') || '0';
  const itemCount = searchParams.get('itemCount') || '0';

  // Restaurant name from params (for embedded use)
  const restaurantNameParam = searchParams.get('restaurantName');
  const bankConfiguredParam = searchParams.get('bankConfigured') === '1';

  const restaurant = restaurantId ? getRestaurantById(restaurantId) : null;
  // A bare /pay (no payment link details, nothing saved by a customer app)
  // is someone who opened the page by hand: explain instead of an empty bill.
  const [hasStoredPayment] = useState(() => {
    try { return Boolean(localStorage.getItem('paymentData')); } catch { return false; }
  });
  const isBarePage = !restaurantId && !orderId && !billId && !hasStoredPayment;

  // Load payment data from localStorage (NOT Firebase - to avoid CORS errors)
  useEffect(() => {
    const loadPaymentDataFromLocalStorage = () => {
      try {
        setLoading(true);
        addDebugLog('Reading payment data from localStorage to avoid CORS errors...');
        
        // Get payment data stored by customer apps
        const storedPaymentData = localStorage.getItem('paymentData');
        
        if (storedPaymentData) {
          const paymentData = JSON.parse(storedPaymentData);
          addDebugLog(`✓ Payment data found in localStorage: ${JSON.stringify(paymentData)}`);
          
          // ✅ NEW: Extract flat fields and create objects for display
          // Payments.jsx stores flat fields, so reconstruct them into objects
          if (paymentData.restaurantName || paymentData.restaurantId) {
            setRestaurantData({
              Restaurant_name: paymentData.restaurantName,
              code: paymentData.restaurantId,
              bankConfigured: paymentData.bankConfigured === true,
            } as RestaurantData);
            addDebugLog(`✓ Loaded restaurant from localStorage: ${paymentData.restaurantName}`);
          }
          
          // Optional: Load customer data from stored field if present
          if (paymentData.customerPhone) {
            setCustomerData({
              names: paymentData.customerName || 'Customer',
              phone: paymentData.customerPhone,
            } as CustomerData);
            addDebugLog(`✓ Loaded customer from localStorage: ${paymentData.customerPhone}`);
          }
        } else {
          addDebugLog('⚠️ No payment data found in localStorage - will use URL parameters');
          
          // Fallback: Try to get restaurant data from store
          if (restaurant) {
            setRestaurantData(restaurant as unknown as RestaurantData);
          }
        }
      } catch (error) {
        console.error('Error reading payment data from localStorage:', error);
        addDebugLog(`❌ Error reading localStorage: ${(error as Error).message}`);
      } finally {
        setLoading(false);
      }
    };

    loadPaymentDataFromLocalStorage();
  }, [restaurant]);

  // Load Razorpay Script
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      setRazorpayLoaded(true);
      addDebugLog('✓ Razorpay script loaded successfully');
    };
    script.onerror = () => {
      addDebugLog('❌ Failed to load Razorpay script');
      setPaymentError('Failed to load payment gateway. Please refresh and try again.');
    };
    document.body.appendChild(script);

    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
    };
  }, []);

  const handlePayNow = async () => {
    try {
      setSavingPayment(true);
      setPaymentError(null);
      addDebugLog('=== RAZORPAY PAYMENT PROCESS STARTED ===');

      if (!razorpayLoaded || !window.Razorpay) {
        throw new Error('Payment gateway not loaded. Please refresh the page and try again.');
      }

      // The restaurant and order come from the customer app (localStorage,
      // then the URL). Nothing else from the browser is trusted: the server
      // sets the amount, the currency and the restaurant's Route split.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let storedPaymentData: any = null;
      try {
        const storedData = localStorage.getItem('paymentData');
        if (storedData) storedPaymentData = JSON.parse(storedData);
      } catch (storageError) {
        addDebugLog(`⚠️ Could not read localStorage: ${(storageError as Error).message}`);
      }
      const finalRestaurantId = String(storedPaymentData?.restaurantId || restaurantId || '');
      const finalCustomerPhone = String(storedPaymentData?.customerPhone || customerPhone || '');
      // A tab bill comes only from the URL; a stored order never replaces it.
      const finalOrderId = billId ? '' : String(storedPaymentData?.orderId || orderId || '');
      const payable = billId
        ? { rid: finalRestaurantId, sessionId, billId }
        : { rid: finalRestaurantId, orderId: finalOrderId };
      if (!finalRestaurantId || (billId ? !sessionId : !finalOrderId)) {
        throw new Error('This payment link is incomplete. Please go back to the menu and try again.');
      }

      addDebugLog('Creating the Razorpay order on the server...');
      const created = await createPaymentOrderOnServer(app, payable);
      const amountMinor = created.amount;
      const currency = created.currency;
      addDebugLog(`✓ Razorpay order created by the server: ${created.razorpayOrderId}`);

      const razorpayKeyId = created.keyId || (import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined) || '';
      if (!razorpayKeyId) {
        throw new Error('Online payment is not configured yet. Please pay at the counter.');
      }
      const restaurantName = created.restaurantName || storedPaymentData?.restaurantName || restaurantNameParam || restaurantData?.Restaurant_name || 'Order IN';

      const razorpayOptions: RazorpayOptions = {
        key: razorpayKeyId,
        amount: amountMinor, // in paise
        currency,
        name: restaurantName,
        description: billId ? `Table bill ${billId}` : `Order #${finalOrderId}`,
        order_id: created.razorpayOrderId,
        customer_notification: 1,
        handler: async (response: RazorpayPaymentData) => {
          try {
            addDebugLog(`✓ Payment completed in Razorpay: ${response.razorpay_payment_id}`);
            // The server checks the payment with Razorpay and marks the order
            // paid. A payment that is not captured yet is retried for about
            // 10 seconds; anything else is shown to the diner (no success
            // message without the server's OK).
            const verifyData = await confirmWithRetry(() => confirmOnlinePaymentOnServer(app, {
              ...payable,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }), addDebugLog);
            addDebugLog('✓ Payment confirmed and order marked paid by the server');

            const paymentMethodMap: Record<string, string> = {
              upi: 'UPI', card: 'Card', netbanking: 'Net Banking', wallet: 'Wallet', emandate: 'E-Mandate',
            };
            const razorpayMethod = verifyData?.method || response.method;
            const actualPaymentMethod = paymentMethodMap[String(razorpayMethod || '').toLowerCase()] || razorpayMethod || 'Online';

            if (isEmbedded) {
              const messageData = {
                type: 'PAYMENT_SUCCESS',
                orderId: finalOrderId,
                ...(billId ? { billId, sessionId } : {}),
                amount: (amountMinor / 100).toFixed(2),
                restaurantId: finalRestaurantId,
                paymentMethod: actualPaymentMethod,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpayOrderId: response.razorpay_order_id,
                razorpaySignature: response.razorpay_signature,
                razorpayMethod,
                razorpayStatus: verifyData?.payment_status || 'captured',
                razorpayAmount: typeof verifyData?.amount === 'number' ? verifyData.amount / 100 : undefined,
                razorpayCurrency: verifyData?.currency,
                transactionId: response.razorpay_order_id,
              };
              const parentOrigin = resolveParentOrigin();
              if (parentOrigin) {
                window.parent.postMessage(messageData, parentOrigin);
              } else {
                // Never broadcast payment details to an unknown embedding page.
                navigate('/pay/status?status=success&paymentId=' + response.razorpay_payment_id);
              }
            } else {
              navigate('/pay/status?status=success&paymentId=' + response.razorpay_payment_id);
            }
          } catch (paymentError) {
            addDebugLog(`⚠️ PAYMENT HANDLER ERROR: ${(paymentError as Error).message}`);
            setPaymentError((paymentError as Error).message || 'The payment could not be confirmed. If money was taken, please contact the restaurant.');
            setSavingPayment(false);
          }
        },
        modal: {
          ondismiss: () => {
            addDebugLog('🚫 Razorpay modal dismissed by user');
            setTimeout(() => {
              setSavingPayment(false);
              setPaymentError('Payment cancelled. Please try again.');
            }, 500);
          },
        },
        prefill: {
          name: customerData?.names || 'Guest Customer',
          contact: finalCustomerPhone,
        },
        theme: {
          color: '#06b6d4',
        },
      };

      addDebugLog(`🎯 OPENING RAZORPAY MODAL WITH AMOUNT: ${(amountMinor / 100).toFixed(2)} ${currency}`);
      try {
        const razor = new window.Razorpay(razorpayOptions);
        razor.open();
      } catch (modalError) {
        addDebugLog(`❌ MODAL OPENING ERROR: ${(modalError as Error).message}`);
        setPaymentError('Failed to open payment modal. Please refresh and try again.');
        setSavingPayment(false);
      }

    } catch (error) {
      addDebugLog(`❌ INITIALIZATION ERROR: ${(error as Error).message}`);
      addDebugLog(`=== PAYMENT PROCESS FAILED ===`);
      setPaymentError((error as Error).message || 'An error occurred. Please try again.');
      console.error('[PaymentHubPage] Payment initialization error:', error);
      setSavingPayment(false);
    }
  };

  const handleRetryPayment = () => {
    setPaymentRetrying(true);
    setPaymentError(null);
    handlePayNow().finally(() => setPaymentRetrying(false));
  };

  const handleBack = () => {
    if (isEmbedded) {
      // Send cancellation message to parent window
      const parentOrigin = resolveParentOrigin();
      if (parentOrigin) {
        window.parent.postMessage({
          type: 'PAYMENT_CANCELLED',
          orderId,
        }, parentOrigin);
      } else {
        navigate(-1);
      }
    } else {
      navigate(-1);
    }
  };

  if (isBarePage) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem', background: '#ffffff' }}>
        <section style={{ maxWidth: '28rem', textAlign: 'center', color: '#1e293b' }} aria-labelledby="pay-hub-bare">
          <CreditCard size={40} color="#06b6d4" aria-hidden="true" style={{ margin: '0 auto 0.75rem' }} />
          <h1 id="pay-hub-bare" style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>Payment Hub</h1>
          <p style={{ color: '#475569', marginBottom: '1.25rem' }}>
            The Payment Hub opens from a customer&apos;s payment link. To see payments, open Ledger or a restaurant&apos;s
            Transactions tab.
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            style={{ padding: '0.65rem 1.25rem', minHeight: '44px', borderRadius: '0.5rem', border: 'none', background: '#06b6d4', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}
          >
            Back to dashboard
          </button>
        </section>
      </main>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      width: '100%',
      background: '#ffffff',
      display: 'flex',
      flexDirection: 'column',
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 9999,
      overflow: 'hidden',
    }}>
      {/* Header with Back Button */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        height: '60px',
        paddingLeft: '1.5rem',
        paddingRight: '1.5rem',
        borderBottom: '1px solid rgba(6, 182, 212, 0.15)',
        background: '#ffffff',
      }}>
        <button
          onClick={handleBack}
          style={{
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0.5rem',
            borderRadius: '8px',
            transition: 'all 0.2s ease',
            color: '#06b6d4',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.background = 'rgba(6, 182, 212, 0.1)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.background = 'transparent';
          }}>
          <ArrowLeft size={24} />
        </button>
      </div>

      {/* Content Area - Scrollable */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        background: '#ffffff',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '2rem 1rem',
      }} className="hide-scrollbar">
        <div style={{ maxWidth: '600px', width: '100%' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {/* Header Card */}
            <div style={{
              background: 'linear-gradient(135deg, #ec4899 0%, #f97316 50%, #06b6d4 100%)',
              borderRadius: '16px',
              padding: '2rem',
              color: 'white',
              boxShadow: '0 10px 30px rgba(6, 182, 212, 0.2)',
              animation: 'slideInUp 0.6s ease',
            }}>
              <h1 style={{ fontSize: '2rem', fontWeight: '900' }}>Payment Hub</h1>
              <p style={{ color: 'rgba(255, 255, 255, 0.9)', marginTop: '0.5rem', fontSize: '1rem' }}>Complete your order payment</p>
            </div>

            {/* Main Card */}
            <div style={{
              background: '#ffffff',
              border: '1px solid rgba(6, 182, 212, 0.2)',
              borderRadius: '16px',
              overflow: 'hidden',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
              animation: 'slideInUp 0.8s ease',
            }}>
              {/* Card Header */}
              <div style={{
                background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                padding: '2rem',
                color: 'white',
              }}>
                <h2 style={{ fontSize: '1.5rem', fontWeight: '700', marginBottom: '0.5rem' }}>Order Confirmation</h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.9)' }}>Please review your order details below</p>
              </div>

              {/* Card Body */}
              <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                {/* Customer Info Section */}
                {customerData && (
                  <div style={{
                    background: '#fef3c7',
                    borderRadius: '12px',
                    padding: '1.5rem',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                      <div style={{
                        width: '3rem',
                        height: '3rem',
                        background: 'linear-gradient(135deg, #f59e0b 0%, #f97316 100%)',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1.5rem',
                      }}>
                        👤
                      </div>
                      <div>
                        <p style={{ fontSize: '0.875rem', color: '#92400e' }}>Customer</p>
                        <h3 style={{ fontSize: '1.25rem', fontWeight: '700', color: '#78350f' }}>
                          {customerData.names || 'Guest Customer'}
                        </h3>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.875rem', color: '#92400e' }}>
                      <p>Phone: {customerPhone}</p>
                      {customerData.status && (
                        <p>Status: {customerData.status}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Restaurant Info */}
                {(restaurantData || restaurant || restaurantNameParam) ? (
                  <div style={{
                    background: '#f0f9fc',
                    borderRadius: '12px',
                    padding: '1.5rem',
                    border: '1px solid rgba(6, 182, 212, 0.3)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                      <div style={{
                        width: '3rem',
                        height: '3rem',
                        background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                        <Package style={{ color: 'white' }} size={24} />
                      </div>
                      <div>
                        <p style={{ fontSize: '0.875rem', color: '#64748b' }}>Restaurant</p>
                        <h3 style={{ fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                          {restaurantNameParam || restaurantData?.Restaurant_name || restaurant?.Restaurant_name}
                        </h3>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.875rem', color: '#475569' }}>
                      {!restaurantNameParam && (
                        <p>Code: {restaurantData?.code || restaurant?.code}</p>
                      )}
                      {(restaurantData?.bankConfigured || bankConfiguredParam) && (
                        <p style={{ color: '#64748b', fontSize: '0.75rem' }}>Account Details: Configured</p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{
                    background: '#f1f5f9',
                    borderRadius: '12px',
                    padding: '1.5rem',
                    color: '#64748b',
                    textAlign: 'center',
                  }}>
                    {loading ? 'Loading restaurant information...' : 'No restaurant selected'}
                  </div>
                )}

                {/* Order Details */}
                <div style={{ border: '1px solid rgba(6, 182, 212, 0.2)', borderRadius: '12px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <h3 style={{ fontWeight: '700', color: '#0f172a', marginBottom: '1rem' }}>Order Details</h3>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '1rem', borderBottom: '1px solid rgba(6, 182, 212, 0.1)' }}>
                    <span style={{ color: '#64748b' }}>{billId ? 'Table bill' : 'Order ID'}</span>
                    <span style={{ fontWeight: '600', color: '#0f172a' }}>{billId || orderId || 'No Order ID'}</span>
                  </div>

                  {customerPhone && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '1rem', borderBottom: '1px solid rgba(6, 182, 212, 0.1)' }}>
                      <span style={{ color: '#64748b' }}>Customer Phone</span>
                      <span style={{ fontWeight: '600', color: '#0f172a' }}>{customerPhone}</span>
                    </div>
                  )}

                  {itemCount !== '0' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '1rem', borderBottom: '1px solid rgba(6, 182, 212, 0.1)' }}>
                      <span style={{ color: '#64748b' }}>Number of Items</span>
                      <span style={{ fontWeight: '600', color: '#0f172a' }}>{itemCount}</span>
                    </div>
                  )}

                  {costPerItem !== '0' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '1rem', borderBottom: '1px solid rgba(6, 182, 212, 0.1)' }}>
                      <span style={{ color: '#64748b' }}>Cost Per Item</span>
                      <span style={{ fontWeight: '600', color: '#0f172a' }}>₹{costPerItem}</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#64748b' }}>Amount</span>
                    <span style={{ fontSize: '1.5rem', fontWeight: '700', background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>₹{amount || '0'}</span>
                  </div>
                </div>

                {/* Payment Methods */}
                <div style={{ border: '1px solid rgba(6, 182, 212, 0.2)', borderRadius: '12px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <h3 style={{ fontWeight: '700', color: '#0f172a', marginBottom: '1rem' }}>Select Payment Method</h3>
                  {['UPI', 'Card', 'Net Banking', 'Wallet'].map((method) => (
                    <label key={method} style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      padding: '1rem',
                      border: '1px solid rgba(6, 182, 212, 0.2)',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      background: selectedPaymentMethod === method ? '#f0f9fc' : '#ffffff',
                      borderColor: selectedPaymentMethod === method ? '#06b6d4' : 'rgba(6, 182, 212, 0.2)',
                    } as React.CSSProperties}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.background = '#f0f9fc';
                      (e.currentTarget as HTMLElement).style.borderColor = '#06b6d4';
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.background = selectedPaymentMethod === method ? '#f0f9fc' : '#ffffff';
                      (e.currentTarget as HTMLElement).style.borderColor = selectedPaymentMethod === method ? '#06b6d4' : 'rgba(6, 182, 212, 0.2)';
                    }}>
                      <input 
                        type="radio" 
                        name="payment" 
                        value={method}
                        checked={selectedPaymentMethod === method}
                        onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                        style={{ cursor: 'pointer', accentColor: '#06b6d4' }} 
                      />
                      <span style={{ color: '#0f172a', fontWeight: '500' }}>{method}</span>
                    </label>
                  ))}
                </div>

                {/* Error Alert */}
                {paymentError && (
                  <div style={{
                    background: '#fee2e2',
                    borderRadius: '12px',
                    padding: '1.5rem',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    display: 'flex',
                    gap: '1rem',
                    alignItems: 'flex-start',
                    animation: 'slideInUp 0.3s ease',
                  }}>
                    <AlertCircle size={24} style={{ color: '#dc2626', flexShrink: 0, marginTop: '0.25rem' }} />
                    <div style={{ flex: 1 }}>
                      <h4 style={{ color: '#991b1b', fontWeight: '700', marginBottom: '0.5rem' }}>Payment Failed</h4>
                      <p style={{ color: '#7f1d1d', fontSize: '0.875rem', marginBottom: '1rem' }}>{paymentError}</p>
                      <button
                        onClick={handleRetryPayment}
                        disabled={savingPayment || paymentRetrying}
                        style={{
                          background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                          color: 'white',
                          padding: '0.5rem 1rem',
                          borderRadius: '8px',
                          border: 'none',
                          fontWeight: '600',
                          cursor: savingPayment || paymentRetrying ? 'not-allowed' : 'pointer',
                          fontSize: '0.875rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          opacity: savingPayment || paymentRetrying ? 0.6 : 1,
                          transition: 'all 0.2s ease',
                        } as React.CSSProperties}
                        onMouseEnter={(e) => {
                          if (!savingPayment && !paymentRetrying) {
                            (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)';
                            (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 12px rgba(220, 38, 38, 0.3)';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!savingPayment && !paymentRetrying) {
                            (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
                            (e.currentTarget as HTMLElement).style.boxShadow = 'none';
                          }
                        }}
                      >
                        <RotateCcw size={16} />
                        {paymentRetrying ? 'Retrying...' : 'Retry Payment'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Amount Summary */}
                <div style={{ background: '#f0f9fc', borderRadius: '12px', padding: '1.5rem', border: '1px solid rgba(6, 182, 212, 0.15)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <h3 style={{ fontWeight: '700', color: '#0f172a', marginBottom: '0.5rem' }}>Price Breakdown</h3>
                  
                  {billLines ? (
                    billLines.map((line) => (
                      <div key={line.code || line.label} style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.875rem' }}>
                        <span>{line.label}</span>
                        <span>{Number(line.amount) < 0 ? '-' : ''}₹{Math.abs(Number(line.amount)).toFixed(2)}</span>
                      </div>
                    ))
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b' }}>
                        <span>Subtotal</span>
                        <span>₹{parseFloat(subtotal).toFixed(2)}</span>
                      </div>

                      {taxAmount !== '0' && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.875rem' }}>
                          <span>Charges &amp; fees</span>
                          <span>₹{parseFloat(taxAmount).toFixed(2)}</span>
                        </div>
                      )}

                      {platformFees !== '0' && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.875rem' }}>
                          <span>Platform charge</span>
                          <span>₹{parseFloat(platformFees).toFixed(2)}</span>
                        </div>
                      )}
                    </>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.125rem', fontWeight: '700', color: '#0f172a', borderTop: '1px solid rgba(6, 182, 212, 0.15)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                    <span>Total Amount</span>
                    <span style={{ background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>₹{parseFloat(amount || '0').toFixed(2)}</span>
                  </div>
                </div>

                {/* Payment Button */}
                <button
                  onClick={handlePayNow}
                  disabled={savingPayment || paymentRetrying || !razorpayLoaded}
                  title={!razorpayLoaded ? 'Payment gateway is loading...' : savingPayment ? 'Processing payment...' : ''}
                  style={{
                    width: '100%',
                    background: (savingPayment || paymentRetrying || !razorpayLoaded) ? 'linear-gradient(135deg, #9ca3af 0%, #6b7280 50%, #4b5563 100%)' : 'linear-gradient(135deg, #06b6d4 0%, #a855f7 50%, #ec4899 100%)',
                    color: 'white',
                    fontWeight: '700',
                    padding: '0.875rem',
                    borderRadius: '10px',
                    border: 'none',
                    cursor: (savingPayment || paymentRetrying || !razorpayLoaded) ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    fontSize: '1.05rem',
                    transition: 'all 0.3s ease',
                    boxShadow: (savingPayment || paymentRetrying || !razorpayLoaded) ? '0 4px 15px rgba(0, 0, 0, 0.1)' : '0 4px 15px rgba(6, 182, 212, 0.3)',
                    height: '48px',
                    opacity: (savingPayment || paymentRetrying || !razorpayLoaded) ? 0.7 : 1,
                  } as React.CSSProperties}
                  onMouseEnter={(e) => {
                    if (!savingPayment && !paymentRetrying && razorpayLoaded) {
                      (e.currentTarget as HTMLElement).style.transform = 'translateY(-3px)';
                      (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 25px rgba(6, 182, 212, 0.5)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!savingPayment && !paymentRetrying && razorpayLoaded) {
                      (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
                      (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 15px rgba(6, 182, 212, 0.3)';
                    }
                  }}
                >
                  <CreditCard size={20} />
                  {!razorpayLoaded ? 'Loading Payment Gateway...' : savingPayment || paymentRetrying ? 'Processing...' : (isEmbedded ? 'Complete Payment' : 'Pay Now')}
                </button>

                <p style={{ fontSize: '0.75rem', color: '#64748b', textAlign: 'center', marginTop: '0.5rem' }}>
                  By clicking "{isEmbedded ? 'Complete Payment' : 'Pay Now'}", you agree to our Terms and Conditions
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
