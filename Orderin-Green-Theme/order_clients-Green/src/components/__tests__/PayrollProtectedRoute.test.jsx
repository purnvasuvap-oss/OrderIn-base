// GENERATED from shared/staff/features/components/__tests__/PayrollProtectedRoute.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PayrollProtectedRoute from '../PayrollProtectedRoute';

const h = vi.hoisted(() => ({ user: null, serverMode: true }));

vi.mock('../../firebase', () => ({ auth: {} }));
vi.mock('../../config/appRestaurant', () => ({ APP_RESTAURANT_ID: 'rid_green' }));
vi.mock('../../utils/serverAuth', () => ({ staffServerAuthEnabled: () => h.serverMode }));
vi.mock('../../pages/PayrollLogin.jsx', () => ({
  clearPayrollSession: () => ['payrollAuth', 'payrollAdminId', 'payrollAdminName'].forEach((k) => sessionStorage.removeItem(k)),
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => {
    Promise.resolve().then(() => cb(h.user));
    return () => {};
  },
}));

const userWith = (claims) => ({ getIdTokenResult: async () => ({ claims }) });
const future = () => Math.floor(Date.now() / 1000) + 600;

const renderPayroll = () =>
  render(
    <MemoryRouter initialEntries={['/staff-management/payroll']}>
      <Routes>
        <Route path="/payroll-login" element={<div>payroll login</div>} />
        <Route
          path="/staff-management/payroll"
          element={
            <PayrollProtectedRoute redirectTo="/payroll-login">
              <div>payroll content</div>
            </PayrollProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

describe('PayrollProtectedRoute', () => {
  beforeEach(() => {
    h.user = null;
    h.serverMode = true;
  });
  afterEach(() => sessionStorage.clear());

  it('redirects to the payroll login when the flag is missing', () => {
    renderPayroll();
    expect(screen.getByText('payroll login')).toBeInTheDocument();
  });

  it('redirects and clears the leftover flag when it is set but there is no payroll claim', async () => {
    sessionStorage.setItem('payrollAuth', 'true');
    sessionStorage.setItem('payrollAdminName', 'Admin');
    h.user = userWith({ staff: true, rid: 'rid_green', role: 'Manager' });
    renderPayroll();
    expect(await screen.findByText('payroll login')).toBeInTheDocument();
    expect(sessionStorage.getItem('payrollAuth')).toBeNull();
    expect(sessionStorage.getItem('payrollAdminName')).toBeNull();
  });

  it('redirects when nobody is signed in to Firebase', async () => {
    sessionStorage.setItem('payrollAuth', 'true');
    renderPayroll();
    expect(await screen.findByText('payroll login')).toBeInTheDocument();
  });

  it('opens Payroll with the flag and a current payroll unlock for this restaurant', async () => {
    sessionStorage.setItem('payrollAuth', 'true');
    h.user = userWith({ staff: true, rid: 'rid_green', sections: { PayrollAccess: future() } });
    renderPayroll();
    expect(await screen.findByText('payroll content')).toBeInTheDocument();
  });

  it('keeps the old flag-only check when server sign-in is off', () => {
    h.serverMode = false;
    sessionStorage.setItem('payrollAuth', 'true');
    renderPayroll();
    expect(screen.getByText('payroll content')).toBeInTheDocument();
  });
});
