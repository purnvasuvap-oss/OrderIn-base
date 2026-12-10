import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

// The customer document: the page listens to it and reads it before leaving.
let customerDoc = { pastOrders: [] };
let pushSnapshot = null;
const snap = () => ({ exists: () => true, data: () => customerDoc });

const mockNavigate = vi.fn();
const mockCancel = vi.fn().mockResolvedValue(undefined);
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../context/CartContext', () => ({
  useCart: () => ({ clearCart: vi.fn(), clearOrderTempState: vi.fn() }),
}));
vi.mock('../../firebaseConfig', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => snap()),
  onSnapshot: vi.fn((_ref, cb) => { pushSnapshot = cb; cb(snap()); return () => {}; }),
}));
vi.mock('../../utils/orderCleanupUtils', () => ({ safeDeleteUnpaidOrders: (...args) => mockCancel(...args) }));

import AwaitingConfirmation from '../AwaitingConfirmation';

const ORDER = { id: 'ORD-1012262', items: [{ name: 'Dosa' }], total: 88, paymentStatus: 'unpaid' };
const setOrder = (fields) => {
  customerDoc = { pastOrders: [{ ...ORDER, ...fields }] };
  act(() => pushSnapshot(snap()));
};
const renderPage = () => render(<MemoryRouter><AwaitingConfirmation /></MemoryRouter>);

describe('AwaitingConfirmation: staff Accept moves the diner on', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    sessionStorage.clear();
    mockNavigate.mockClear();
    mockCancel.mockClear();
    localStorage.setItem('user', JSON.stringify({ phone: '+910000000000' }));
    sessionStorage.setItem('pendingOrderId', ORDER.id);
    customerDoc = { pastOrders: [{ ...ORDER, status: 'Pending', awaitingConfirmation: true }] };
  });
  afterEach(() => vi.useRealTimers());

  const lastPath = () => String(mockNavigate.mock.calls.at(-1)?.[0] || '');

  it('goes to /payments when staff Accept (status Confirmed)', async () => {
    renderPage();
    setOrder({ status: 'Confirmed', awaitingConfirmation: false });
    expect(screen.getByRole('heading', { name: /Order Confirmed/ })).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(2100); });
    expect(lastPath()).toMatch(/^\/payments/);
    expect(JSON.parse(sessionStorage.getItem('confirmedOrderData')).id).toBe(ORDER.id);
  });

  it('safety net: an older staff tab writing "Preparing" with the flag cleared still moves on', async () => {
    renderPage();
    setOrder({ status: 'Preparing', awaitingConfirmation: false });
    await act(async () => { vi.advanceTimersByTime(2100); });
    expect(lastPath()).toMatch(/^\/payments/);
  });

  it('View Cart on an order staff already accepted goes to pay, and cancels nothing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await act(async () => { vi.advanceTimersByTime(91000); });
    expect(screen.getByRole('heading', { name: 'Still waiting for the restaurant' })).toBeInTheDocument();
    // Staff accept, but this copy of the page hasn't heard yet.
    customerDoc = { pastOrders: [{ ...ORDER, status: 'Confirmed', awaitingConfirmation: false }] };
    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(lastPath()).toMatch(/^\/payments/));
    expect(mockCancel).not.toHaveBeenCalled();
  });

  it('Cancel order on an order still waiting cancels only that order', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await act(async () => { vi.advanceTimersByTime(91000); });
    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(mockCancel).toHaveBeenCalledWith('+910000000000', ORDER.id));
  });

  it('Keep waiting keeps listening, so a late Accept still moves on', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await act(async () => { vi.advanceTimersByTime(91000); });
    await user.click(screen.getByRole('button', { name: /Keep waiting/ }));
    expect(screen.queryByRole('heading', { name: 'Still waiting for the restaurant' })).not.toBeInTheDocument();
    setOrder({ status: 'Confirmed', awaitingConfirmation: false });
    await act(async () => { vi.advanceTimersByTime(2100); });
    expect(lastPath()).toMatch(/^\/payments/);
  });

  it('a rejected order still shows "Order Not Available"', () => {
    renderPage();
    setOrder({ status: 'Rejected', awaitingConfirmation: false });
    expect(screen.getByRole('heading', { name: 'Order Not Available' })).toBeInTheDocument();
  });
});
