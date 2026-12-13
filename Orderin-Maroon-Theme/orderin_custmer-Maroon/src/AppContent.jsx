import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from './login/login';
import useAppBranding from './brand/useAppBranding';
import LegalPage from './components/Legal/LegalPage';
const PublicMenu = lazy(() => import('./publicMenu/PublicMenu'));
import Menu from './menu/Menu';
import Help from './help/Help';
import About from './help/About';
import OrderInAbout from './help/OrderInAbout';
import ItemDetails from './itemDetails/ItemDetails';
import Profile from './profile/Profile';
import Cart from './cart/Cart';
import Bill from './Bill';
import Payments from './payments/Payments';
import PaymentSuccess from './payments/PaymentSuccess';
import ReviewPage from './review/ReviewPage';
import CounterCode from './payments/CounterCode';
import OnlinePayment from './payments/OnlinePayment';
import AwaitingConfirmation from './payments/AwaitingConfirmation';
import Loading from './Loading';
import ProtectedRoute from './components/ProtectedRoute';
import SignedInRedirect from './components/SignedInRedirect';
import AcceptingOrdersModal from './components/AcceptingOrdersModal';
import { subscribeAcceptingOrders } from './firebaseConfig';
import { useGlobalBackButton } from './hooks/useGlobalBackButton';
import ServiceRequestButton from "./components/ServiceRequestButton";
import TabStarter from "./tab/TabStarter";
import MyTab from "./tab/MyTab";
import JoinTab from "./tab/JoinTab";

/**
 * AppContent - Main routing component
 * 
 * ROUTING STRUCTURE & BACK-BUTTON BEHAVIOR:
 *
 * PUBLIC ROUTES (No auth required):
 * - / (public pre-login flipbook menu) → Back button: PREVENT
 * - /login → Back button: PREVENT
 *
 * PROTECTED ROUTES (Auth required):
 * - /menu → Back button: Go to Login
 * - /help, /about, /about-orderin → Back button: Go to Menu
 * - /item/:slug → Back button: Go to Menu
 * - /profile → Back button: Go to Menu
 * 
 * PAYMENT FLOW (Special handling - normal back within flow):
 * - /cart → Back button: Go to Menu (exits payment)
 * - /bill → Back button: Go to Menu (exits payment)
 * - /payments → Back button: Go to Cart (payment flow)
 * - /online-payment → Back button: Go to Payments (payment flow - Online payment only)
 * - /counter-code → Back button: Go to Payments (payment flow)
 * - /payment-success → Back button: Go to Menu
 * 
 * KEY DECISIONS:
 * 1. Payment flow pages keep normal back to allow navigation within flow
 * 2. All other pages use 'replace' navigation to prevent history stepping
 * 3. ProtectedRoute guards prevent unauthorized access
 * 4. Global back button handler enforces rules across the app
 */
function AppContent({ isLoading, setIsLoading }) {
  useAppBranding(); // white-label name, logo and colours (TODO F9)
  // Enable strict global back button handler
  useGlobalBackButton();

  const location = useLocation();

  // Global "restaurant not serving" popup — shown on every page except
  // /login (which already surfaces this inline) so a customer browsing the
  // public menu or an already-logged-in customer browsing the menu/cart/etc.
  // finds out immediately, not just when they try to check out.
  const [acceptingOrders, setAcceptingOrders] = useState(true);
  const [acceptingOrdersDismissed, setAcceptingOrdersDismissed] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeAcceptingOrders((value) => {
      setAcceptingOrders(value);
      // Reset the dismissal once orders resume, so if it's paused again
      // later the popup shows fresh instead of staying dismissed forever.
      if (value) setAcceptingOrdersDismissed(false);
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const showAcceptingOrdersModal =
    !acceptingOrders && !acceptingOrdersDismissed && location.pathname !== '/login';

  return (
    <div className="App">
      <Loading isLoading={isLoading} />
      {showAcceptingOrdersModal && (
        <AcceptingOrdersModal onClose={() => setAcceptingOrdersDismissed(true)} />
      )}
      <Routes>
        {/* ===== PUBLIC ROUTES (No Auth Required) ===== */}

        {/* Public pre-login flipbook menu - new QR landing page */}
        <Route
          path="/"
          element={
            <Suspense fallback={<Loading isLoading={true} />}>
              <PublicMenu setIsLoading={setIsLoading} />
            </Suspense>
          }
        />

        {/* Login - now at /login */}
        <Route path="/login" element={<SignedInRedirect><Login setIsLoading={setIsLoading} /></SignedInRedirect>} />
        {/* Privacy, terms and refunds: public (TODO F7) */}
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="/refunds" element={<LegalPage kind="refunds" />} />

        {/* ===== PROTECTED ROUTES (Auth Required) ===== */}
        
        {/* Main Navigation Routes */}
        <Route
          path="/menu"
          element={
            <ProtectedRoute>
              <Menu setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* Info & Help Routes */}
        <Route
          path="/help"
          element={
            <ProtectedRoute>
              <Help setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/about"
          element={
            <ProtectedRoute>
              <About setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/about-orderin"
          element={
            <ProtectedRoute>
              <OrderInAbout setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* Item & Details Routes */}
        <Route
          path="/item/:slug"
          element={
            <ProtectedRoute>
              <ItemDetails setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* User Account Routes */}
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Profile setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* ===== PAYMENT FLOW ROUTES (Sequential: Cart → Bill → Payments → Counter Code → Success) ===== */}
        
        <Route
          path="/cart"
          element={
            <ProtectedRoute>
              <Cart setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/bill"
          element={
            <ProtectedRoute>
              <Bill setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/payments"
          element={
            <ProtectedRoute>
              <Payments setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* Review (once per customer, ever) between payment and the bill */}
        <Route
          path="/review"
          element={
            <ProtectedRoute>
              <ReviewPage setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/payment-success"
          element={
            <ProtectedRoute>
              <PaymentSuccess setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/counter-code"
          element={
            <ProtectedRoute>
              <CounterCode setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/online-payment"
          element={
            <ProtectedRoute>
              <OnlinePayment setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* ===== AWAITING CONFIRMATION ROUTE ===== */}
        <Route
          path="/awaiting-confirmation"
          element={
            <ProtectedRoute>
              <AwaitingConfirmation setIsLoading={setIsLoading} />
            </ProtectedRoute>
          }
        />

        {/* ===== PAY-LATER TABLES (Maroon) ===== */}
        <Route
          path="/tab"
          element={
            <ProtectedRoute>
              <MyTab />
            </ProtectedRoute>
          }
        />
        <Route
          path="/tab/join"
          element={
            <ProtectedRoute>
              <JoinTab />
            </ProtectedRoute>
          }
        />

        {/* ===== CATCH-ALL (404 Redirect) ===== */}
        <Route path="*" element={<Navigate to="/menu" replace />} />
      </Routes>
      <ServiceRequestButton />
      <TabStarter />
    </div>
  );
}

export default AppContent;
