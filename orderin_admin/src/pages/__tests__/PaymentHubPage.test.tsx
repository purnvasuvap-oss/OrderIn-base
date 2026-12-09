import { render, screen } from '@testing-library/react';
import { PaymentHubPage } from '../PaymentHubPage';
import { useAppStore } from '../../store';
import { applyStoreMock, buildStoreState, makeRestaurant } from '../../test/mockStore';

const mockNavigate = vi.fn();
let searchString = '';
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useSearchParams: () => [new URLSearchParams(searchString), vi.fn()],
  };
});
vi.mock('../../store', () => ({ useAppStore: vi.fn() }));
vi.mock('../../config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  updateDoc: vi.fn().mockResolvedValue(undefined),
}));

describe('PaymentHubPage', () => {
  beforeEach(() => {
    searchString = '';
    localStorage.clear();
    applyStoreMock(useAppStore, buildStoreState());
  });

  it('a bare /pay explains where payments are and offers a way back', () => {
    const { asFragment } = render(<PaymentHubPage />);
    expect(asFragment()).toMatchSnapshot();
    expect(screen.getByText(/opens from a customer's payment link/)).toBeInTheDocument();
    expect(screen.queryByText('No restaurant selected')).not.toBeInTheDocument();
    screen.getByRole('button', { name: 'Back to dashboard' }).click();
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard');
  });

  it('renders the Payment Hub heading and the order confirmation card', () => {
    searchString = 'oid=ORD-1';
    render(<PaymentHubPage />);

    expect(screen.getByRole('heading', { name: 'Payment Hub' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Order Confirmation' })).toBeInTheDocument();
  });

  it('shows "No restaurant selected" when a payment link has no restaurant data', () => {
    searchString = 'oid=ORD-1';
    render(<PaymentHubPage />);
    expect(screen.getByText('No restaurant selected')).toBeInTheDocument();
  });

  it('reads restaurant details from localStorage payment data', () => {
    localStorage.setItem(
      'paymentData',
      JSON.stringify({ restaurantName: 'Cafe Mocha', restaurantId: 'REST09', bankConfigured: true }),
    );

    render(<PaymentHubPage />);

    expect(screen.getByText('Cafe Mocha')).toBeInTheDocument();
    expect(screen.getByText('Account Details: Configured')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/HDFC|123456/);
  });

  it('shows a table tab bill (billId) with its bill lines', () => {
    const lines = [
      { code: 'items', label: 'Items subtotal', amount: 1000 },
      { code: 'charge:svc', label: 'Service charge', amount: 20 },
      { code: 'platform_fee', label: 'Platform charge', amount: 50 },
      { code: 'platform_fee_tax', label: 'GST 18% on Platform charge', amount: 9 },
      { code: 'total', label: 'Total', amount: 1079 },
    ];
    searchString = `rid=r1&sessionId=TS-1&billId=TS-1-B1&total=1079&bill=${encodeURIComponent(JSON.stringify(lines))}`;
    render(<PaymentHubPage />);
    expect(screen.getByText('Table bill')).toBeInTheDocument();
    expect(screen.getByText('TS-1-B1')).toBeInTheDocument();
    expect(screen.getByText('Service charge')).toBeInTheDocument();
    expect(screen.getByText('GST 18% on Platform charge')).toBeInTheDocument();
    expect(screen.queryByText('No Order ID')).not.toBeInTheDocument();
  });

  it('falls back to the store restaurant when the rid param is set', () => {
    searchString = 'rid=r1';
    // Return a stable reference — the page has an effect keyed on the restaurant object.
    const storeRestaurant = makeRestaurant({ id: 'r1', Restaurant_name: 'Store Diner' });
    applyStoreMock(
      useAppStore,
      buildStoreState({
        getRestaurantById: vi.fn(() => storeRestaurant),
      }),
    );

    render(<PaymentHubPage />);

    expect(screen.getByText('Store Diner')).toBeInTheDocument();
  });
});
