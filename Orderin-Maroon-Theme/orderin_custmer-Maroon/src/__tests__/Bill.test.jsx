import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import Bill from '../Bill';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
// The bill reads the order from Firestore first (PR #9 rectification, item 2).
const cloud = { docs: {}, wait: null };
vi.mock('../config/appRestaurant', async (importOriginal) => ({ ...(await importOriginal()), APP_RESTAURANT_ID: 'orderin_restaurant_test' }));
vi.mock('html2pdf.js', () => ({ default: () => ({ set: () => ({ from: () => ({ save: () => Promise.resolve() }) }) }) }));

const mockUseCart = vi.fn();
vi.mock('../context/CartContext', () => ({ useCart: () => mockUseCart() }));

const order = {
  id: 555,
  items: [{ name: 'Dosa', price: '₹120', quantity: 2 }],
  subtotal: '240.00',
  taxes: '12.00',
  total: '252.00',
  paymentMethod: 'UPI',
  timestamp: new Date('2026-02-01T10:00:00Z').toISOString(),
};

const renderBill = () =>
  render(
    <MemoryRouter>
      <Bill />
    </MemoryRouter>,
  );

describe('Bill', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    cloud.docs = {};
    cloud.wait = null;
    doc.mockImplementation((_db, ...path) => path.join('/'));
    getDoc.mockImplementation(async (path) => {
      if (cloud.wait) await cloud.wait;
      const data = cloud.docs[path];
      return { exists: () => data !== undefined, data: () => data };
    });
    mockUseCart.mockReturnValue({ orderHistory: [order] });
  });

  it('renders the "Receipt Not Available" state when there is no order', async () => {
    mockUseCart.mockReturnValue({ orderHistory: [] });
    renderBill();
    expect(await screen.findByRole('heading', { name: 'Receipt Not Available' })).toBeInTheDocument();
  });

  it('renders the receipt with items, totals and payment method', async () => {
    renderBill();
    expect(await screen.findByText('Dosa')).toBeInTheDocument();
    expect(screen.getByText('₹252.00')).toBeInTheDocument();
    expect(screen.getByText('UPI')).toBeInTheDocument();
    expect(screen.getByText('Order ID: 555')).toBeInTheDocument();
  });

  it('navigates back to the menu from the Done button', async () => {
    const user = userEvent.setup();
    renderBill();

    await user.click(await screen.findByRole('button', { name: 'Done' }));

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/menu'));
  });

  it('shows a combo with its sub-dishes and the combo savings', async () => {
    mockUseCart.mockReturnValue({ orderHistory: [{
      ...order,
      items: [{
        name: 'Party Combo', kind: 'combo', price: 699, quantity: 1,
        combo: { discountUnit: 137, items: [{ name: 'Margherita', quantity: 1 }, { name: 'Coke', quantity: 2 }] },
      }],
      comboSavings: 137,
    }] });
    renderBill();
    expect(await screen.findByText('Party Combo')).toBeInTheDocument();
    expect(screen.getByText('Margherita')).toBeInTheDocument();
    expect(screen.getByText('2 × Coke')).toBeInTheDocument();
    expect(screen.getByText('Combo savings')).toBeInTheDocument();
    expect(screen.getByText('₹137.00')).toBeInTheDocument();
  });

  it('shows a confirm-first order from the cloud when this browser has no history', async () => {
    localStorage.setItem('user', JSON.stringify({ phone: '+919800000001' }));
    sessionStorage.setItem('pendingOrderId', 'ORD-1112265');
    cloud.docs['Restaurant/orderin_restaurant_test/orders/ORD-1112265'] = {
      ...order, id: 'ORD-1112265', phone: '+919800000001', paymentMethod: 'Cash', paymentStatus: 'paid',
    };
    mockUseCart.mockReturnValue({ orderHistory: [] });
    renderBill();
    expect(await screen.findByText('Dosa')).toBeInTheDocument();
    expect(screen.getByText('₹252.00')).toBeInTheDocument();
    expect(screen.getByText('Paid By:')).toBeInTheDocument();
    expect(screen.getByText('Cash')).toBeInTheDocument();
    expect(screen.queryByText('Receipt Not Available')).not.toBeInTheDocument();
  });

  it('says "Preparing your receipt…" while the order loads', async () => {
    let release;
    cloud.wait = new Promise((r) => { release = r; });
    localStorage.setItem('user', JSON.stringify({ phone: '+919800000001' }));
    mockUseCart.mockReturnValue({ orderHistory: [] });
    renderBill();
    expect(screen.getByRole('heading', { name: 'Preparing your receipt…' })).toBeInTheDocument();
    release();
    expect(await screen.findByRole('heading', { name: 'Receipt Not Available' })).toBeInTheDocument();
  });
});
