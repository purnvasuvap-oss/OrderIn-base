import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setDoc, updateDoc, getDocs } from 'firebase/firestore';

// VITE_ORDER_API=server: checkout goes through the server (confirmFirst) and
// nothing is written to customers/{phone} from the browser (TODO A5).
const placeOrderOnServer = vi.fn();
vi.mock('../../utils/serverOrders', () => ({
  serverOrdersEnabled: () => true,
  placeOrderOnServer: (...a) => placeOrderOnServer(...a),
}));
vi.mock('../../firebaseConfig', () => ({
  app: { name: 'test-app' },
  db: {},
  subscribeAcceptingOrders: (cb) => { cb(true); return () => {}; },
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => vi.fn() };
});
const cart = {
  cartItems: [{ id: 'dosa', name: 'Dosa', price: '₹120', quantity: 2, instructions: '' }],
  updateQuantity: vi.fn(), updateInstructions: vi.fn(), removeFromCart: vi.fn(),
  getTotalPrice: () => '240.00', clearCart: vi.fn(), placeOrder: vi.fn(), orderHistory: [], currentTableNo: '4', saveOrderTempState: vi.fn(),
};
vi.mock('../../context/CartContext', () => ({ useCart: () => cart }));
vi.mock('../../Footer/Footer', () => ({ default: () => null }));

const { default: Cart } = await import('../Cart');
const { APP_RESTAURANT_ID } = await import('../../config/appRestaurant');

describe('Cart in server mode', () => {
  it('on a pay-later table the button says "Place order, pay later" and the round goes on the tab', async () => {
    localStorage.setItem('user', JSON.stringify({ phone: '+919800000001' }));
    sessionStorage.setItem('orderin_tab', JSON.stringify({ rid: APP_RESTAURANT_ID, mode: 'postpaid', status: 'member', sessionId: 'TS-5', tableNo: '5' }));
    getDocs.mockResolvedValue({ docs: [{ data: () => ({ name: 'Dosa', availability: 'Yes' }) }] });
    placeOrderOnServer.mockReset();
    placeOrderOnServer.mockResolvedValue({ id: 'ORD-0812261', paymentStatus: 'on_tab' });
    render(<MemoryRouter><Cart /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Checkout' })).toBeNull();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Place order, pay later' }));
    await waitFor(() => expect(placeOrderOnServer).toHaveBeenCalledTimes(1));
    const sent = placeOrderOnServer.mock.calls[0][0];
    expect(sent).toMatchObject({ sessionId: 'TS-5', tableNo: '5', clientCaps: ['combos', 'tabs'] });
    expect(sent.paymentMethod).toBeUndefined();
    expect(sent.confirmFirst).toBeUndefined();
    await waitFor(() => expect(cart.clearCart).toHaveBeenCalled());
    expect(cart.saveOrderTempState).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
    sessionStorage.clear();
    placeOrderOnServer.mockReset();
    cart.clearCart.mockClear();
  });

  it('places the order on the server and writes nothing from the browser', async () => {
    localStorage.setItem('user', JSON.stringify({ phone: '+919800000001' }));
    getDocs.mockResolvedValue({ docs: [{ data: () => ({ name: 'Dosa', availability: 'Yes' }) }] });
    placeOrderOnServer.mockResolvedValue({ id: 'ORD-0712261', subtotal: 240, taxes: 0, total: 252 });
    render(<MemoryRouter><Cart /></MemoryRouter>);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Checkout' }));
    await waitFor(() => expect(placeOrderOnServer).toHaveBeenCalledTimes(1));
    expect(placeOrderOnServer.mock.calls[0][0]).toMatchObject({ confirmFirst: true, rid: expect.any(String) });
    expect(sessionStorage.getItem('pendingOrderId')).toBe('ORD-0712261');
    await waitFor(() => expect(cart.saveOrderTempState).toHaveBeenCalledWith('ORD-0712261', cart.cartItems, expect.objectContaining({ total: 252 }), 'unpaid'));
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
  });
});
