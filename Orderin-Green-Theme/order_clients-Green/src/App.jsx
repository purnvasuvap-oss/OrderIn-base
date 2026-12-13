// src/App.jsx
import React from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import routes from "./routes.jsx";
import StaffNotFound from "./pages/StaffNotFound.jsx";
import Header from "./components/Header.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import SectionProtectedRoute from "./components/SectionProtectedRoute.jsx";
import PayrollProtectedRoute from "./components/PayrollProtectedRoute.jsx";
import Login from "./pages/Login.jsx";
import MenuLogin from "./pages/MenuLogin.jsx";
import FinanceLogin from "./pages/FinanceLogin.jsx";

import InventoryLogin from "./pages/InventoryLogin.jsx";
import StaffLogin from "./pages/StaffLogin.jsx";
import StaffPortalLogin from "./pages/StaffPortalLogin.jsx";
import PayrollLogin from "./pages/PayrollLogin.jsx";
import { NotificationProvider } from "./contexts/NotificationContext.jsx";

// Pages load on first visit, so the login screen does not download the whole app.
const Dashboard = React.lazy(() => import("./pages/Dashboard.jsx"));
const Orders = React.lazy(() => import("./pages/Orders.jsx"));
const OnlineOrdersPage = React.lazy(() => import("./pages/OnlineOrdersPage.jsx"));
const OnlineOrdersSettings = React.lazy(() => import("./pages/OnlineOrdersSettings.jsx"));
const MenuPage = React.lazy(() => import("./pages/MenuPage.jsx"));
const Promotions = React.lazy(() => import("./pages/Promotions.jsx"));
const Inventory = React.lazy(() => import("./pages/Inventory.jsx"));
const Finance = React.lazy(() => import("./pages/Finance.jsx"));
const NotificationPage = React.lazy(() => import("./pages/NotificationPage.jsx"));
const TableManagement = React.lazy(() => import("./pages/TableManagement.jsx"));
const StaffManagement = React.lazy(() => import("./pages/StaffManagement.jsx"));
const Payroll = React.lazy(() => import("./pages/Payroll.jsx"));
const AttendanceDisplay = React.lazy(() => import("./pages/AttendanceDisplay.jsx"));
const StaffSelfService = React.lazy(() => import("./pages/StaffSelfService.jsx"));
const KitchenDisplay = React.lazy(() => import("./pages/KitchenDisplay.jsx"));
const StaffSettings = React.lazy(() => import("./pages/StaffSettings.jsx"));
const StaffReports = React.lazy(() => import("./pages/StaffReports.jsx"));

function App() {
  return (
    <NotificationProvider>
      <Router>
      <React.Suspense fallback={<div className="route-loading" role="status" aria-live="polite">Loading…</div>}>
      <Routes>
        {/* Public login route (no header) */}
        <Route path={routes.login} element={<Login />} />

        {/* Protected Routes with Header */}
        <Route
          path={routes.dashboard}
          element={
            <ProtectedRoute>
              <>
                <Header />
                <Dashboard />
              </>
            </ProtectedRoute>
          }
        />

        <Route
          path={routes.orders}
          element={
            <ProtectedRoute>
              <>
                <Header />
                <Orders />
              </>
            </ProtectedRoute>
          }
        />

        {/* Menu Routes */}
        <Route
          path={routes.menuLogin}
          element={
            <ProtectedRoute>
              <MenuLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.menu}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="menuAuth" redirectTo={routes.menuLogin}>
                <>
                  <Header />
                  <MenuPage />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Swiggy / Zomato orders, side by side (open to all staff, like Orders) */}
        <Route
          path={routes.onlineOrders}
          element={
            <ProtectedRoute>
              <>
                <Header />
                <OnlineOrdersPage />
              </>
            </ProtectedRoute>
          }
        />

        {/* Swiggy / Zomato settings (Menu PIN, like Menu and Promotions) */}
        <Route
          path={routes.onlineOrdersSettings}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="menuAuth" redirectTo={routes.menuLogin}>
                <>
                  <Header />
                  <OnlineOrdersSettings />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Promotions Route */}
        <Route
          path={routes.promotions}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="menuAuth" redirectTo={routes.menuLogin}>
                <>
                  <Header />
                  <Promotions />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Finance Routes */}
        <Route
          path={routes.financeLogin}
          element={
            <ProtectedRoute>
              <FinanceLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.finance}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="financeAuth" redirectTo={routes.financeLogin}>
                <>
                  <Header />
                  <Finance />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Inventory Routes */}
        <Route
          path={routes.inventoryLogin}
          element={
            <ProtectedRoute>
              <InventoryLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.inventory}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="inventoryAuth" redirectTo={routes.inventoryLogin}>
                <>
                  <Header />
                  <Inventory />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Table Management Route */}
        <Route
          path={routes.tableManagement}
          element={
            <ProtectedRoute>
              <>
                <Header />
                <TableManagement />
              </>
            </ProtectedRoute>
          }
        />

        {/* Staff Management Routes */}
        <Route
          path={routes.staffLogin}
          element={
            <ProtectedRoute>
              <StaffLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.staffPortalLogin}
          element={
            <ProtectedRoute>
              <StaffPortalLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.staffManagement}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="staffAuth" redirectTo={routes.staffLogin}>
                <>
                  <Header />
                  <StaffManagement />
                </>
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.payrollLogin}
          element={
            <ProtectedRoute>
              <PayrollLogin />
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.staffPayroll}
          element={
            <ProtectedRoute>
              <PayrollProtectedRoute redirectTo={routes.payrollLogin}>
                <>
                  <Header />
                  <Payroll />
                </>
              </PayrollProtectedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.attendanceDisplay}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="staffAuth" redirectTo={routes.staffLogin}>
                <AttendanceDisplay />
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.staffPayrollRun}
          element={
            <ProtectedRoute>
              <PayrollProtectedRoute redirectTo={routes.payrollLogin}>
                <>
                  <Header />
                  <Payroll />
                </>
              </PayrollProtectedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.staffSelfService}
          element={
            <ProtectedRoute>
              <SectionProtectedRoute storageKey="staffPortalAuth" redirectTo={routes.staffPortalLogin}>
                <StaffSelfService />
              </SectionProtectedRoute>
            </ProtectedRoute>
          }
        />

        {/* Kitchen Display Route — kiosk screen, deliberately no shared
            <Header/> chrome (bell/logout bar) so the board stays minimal
            and readable from a distance. */}
        <Route
          path={routes.kitchen}
          element={
            <ProtectedRoute>
              <KitchenDisplay />
            </ProtectedRoute>
          }
        />

        {/* Settings and Reports (shared/staff/features) */}
        <Route
          path={routes.settings}
          element={
            <ProtectedRoute>
              <>
                  <Header />
                  <StaffSettings />
                </>
            </ProtectedRoute>
          }
        />
        <Route
          path={routes.reports}
          element={
            <ProtectedRoute>
              <>
                  <Header />
                  <StaffReports />
                </>
            </ProtectedRoute>
          }
        />
        {/* /tables is the Tables page */}
        <Route path={routes.tables} element={<Navigate to={routes.tableManagement} replace />} />
        {/* Notification Route */}
        <Route
          path={routes.notification}
          element={
            <ProtectedRoute>
              <>
                <Header />
                <NotificationPage />
              </>
            </ProtectedRoute>
          }
        />

        {/* Redirect unknown paths */}
        <Route path="*" element={<StaffNotFound />} />
      </Routes>
      </React.Suspense>
      </Router>
    </NotificationProvider>
  );
}

export default App;
