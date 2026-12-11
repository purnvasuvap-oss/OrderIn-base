// PR #9 rectification, item 3: after the diner pays, a confirm-first order
// must not ask for Accept again. Uses the real order-state helpers.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Orders from '../Orders';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => vi.fn(),
  useLocation: () => ({ state: null, pathname: '/orders' }),
}));
const feed = vi.hoisted(() => ({ orders: [] }));
vi.mock('../../services/orderService', async (importOriginal) => ({
  ...(await importOriginal()),
  subscribeRecentOrders: (cb) => { cb(feed.orders); return () => {}; },
  updateOrderStatus: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../services/aggregatorService', () => ({ subscribeAggregatorOrders: () => () => {}, advanceAggregatorOrder: vi.fn() }));
vi.mock('../../components/AggregatorInbox/AggregatorInbox', () => ({ default: () => null }));
vi.mock('../../components/OrderItemListModal/OrderItemListModal', () => ({ default: () => null }));
vi.mock('../../components/AllOrdersOverlay/AllOrdersOverlay', () => ({ default: () => null }));
vi.mock('../../components/ManualOrderModal', () => ({ default: () => null }));

const base = { username: 'Neha', tableNumber: '3', phoneNumber: '777', items: [{ name: 'Vada', quantity: 1 }], timestamp: Date.now() };
const renderOrders = () => render(<MemoryRouter><Orders /></MemoryRouter>);

describe('confirm-first orders on /orders', () => {
  it('shows Accept while the order waits for the restaurant', () => {
    feed.orders = [{ ...base, id: 'ORD-C1', status: 'Pending', awaitingConfirmation: true, paymentStatus: 'unpaid' }];
    renderOrders();
    expect(screen.getAllByRole('button', { name: 'Accept' }).length).toBeGreaterThan(0);
  });

  it('after the diner pays, no Accept / Reject again', () => {
    feed.orders = [{ ...base, id: 'ORD-C2', status: 'Confirmed', awaitingConfirmation: false, paymentStatus: 'paid' }];
    renderOrders();
    expect(screen.getAllByText('ORD-C2').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });
});
