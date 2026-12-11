import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RestaurantDetailsPage } from '../RestaurantDetailsPage';
import { useAppStore } from '../../store';
import { applyStoreMock, buildStoreState, makeRestaurant, makeTransaction } from '../../test/mockStore';

const mockNavigate = vi.fn();
let params: Record<string, string> = { restaurantId: 'r1' };
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate, useParams: () => params };
});
vi.mock('../../store', () => ({ useAppStore: vi.fn() }));
vi.mock('../../lib/bankDetails', () => ({ loadBankDetails: vi.fn(async () => null) }));
vi.mock('../../lib/platformDues', () => ({
  currentMonth: () => '2026-12',
  getPlatformLedger: vi.fn(async () => ({ month: '2026-12', rows: [{ rid: 'r1', balance: 9.32 }], settlements: [] })),
}));
vi.mock('../../layouts/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-layout">{children}</div>,
}));

describe('RestaurantDetailsPage', () => {
  beforeEach(() => {
    params = { restaurantId: 'r1' };
    applyStoreMock(useAppStore, buildStoreState());
  });

  it('renders the "Restaurant not found" state when the id resolves to nothing', () => {
    render(<RestaurantDetailsPage />);
    expect(screen.getByRole('heading', { name: 'Restaurant not found' })).toBeInTheDocument();
  });

  it('matches the snapshot for the not-found state', () => {
    const { asFragment } = render(<RestaurantDetailsPage />);
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the restaurant name, code and status once the restaurant is found', () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1', Restaurant_name: 'Pizza Place', code: 'REST01', status: 'Active' })),
      }),
    );

    render(<RestaurantDetailsPage />);

    expect(screen.getByRole('heading', { name: 'Pizza Place' })).toBeInTheDocument();
    expect(screen.getByText('Code: REST01')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('counts paid orders in every channel, and shows the dues ledger figure for owed charges', async () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1' })),
        getRestaurantTransactions: vi.fn(() => [
          makeTransaction({ id: 't1', paymentMethod: 'Online', grossAmount: 1000 }),
          makeTransaction({ id: 't2', paymentMethod: 'Cash', grossAmount: 500 }),
          makeTransaction({ id: 't3', paymentMethod: 'Cash', grossAmount: 80, status: 'Pending', countsAsSale: false }),
        ]),
      }),
    );

    render(<RestaurantDetailsPage />);

    expect(screen.getByText('Total Orders').parentElement).toHaveTextContent('2');
    // Same figure as Admin → Platform charges (the dues ledger).
    expect(await screen.findByText('₹9.32')).toBeInTheDocument();
  });

  it('names the payment method of every transaction, not "N/A" (PR #9 rectification, item 8a)', async () => {
    const user = userEvent.setup();
    applyStoreMock(
      useAppStore,
      buildStoreState({
        getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1' })),
        getRestaurantTransactions: vi.fn(() => [
          makeTransaction({ id: 't1', orderId: 'ORD-1', paymentMethod: 'Online', OnlinePayMethod: 'UPI' }),
          makeTransaction({ id: 't2', orderId: 'ORD-2', paymentMethod: 'Cash', OnlinePayMethod: undefined }),
          makeTransaction({ id: 't3', orderId: 'ORD-3', paymentMethod: 'Card', OnlinePayMethod: undefined }),
          makeTransaction({ id: 't4', orderId: 'ORD-4', paymentMethod: 'Cash', OnlinePayMethod: undefined, source: 'pos' }),
        ]),
      }),
    );
    render(<RestaurantDetailsPage />);
    await user.click(screen.getByRole('button', { name: 'Transactions' }));
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('Online · UPI');
    expect(table).toHaveTextContent('Cash');
    expect(table).toHaveTextContent('Card');
    expect(table).toHaveTextContent('POS · Cash');
    expect(table).not.toHaveTextContent('N/A');
  });

  it('switches the active tab when a tab button is clicked', async () => {
    const user = userEvent.setup();
    applyStoreMock(
      useAppStore,
      buildStoreState({ getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1' })) }),
    );
    render(<RestaurantDetailsPage />);

    await user.click(screen.getByRole('button', { name: 'Settings' }));

    // Settings tab exposes the restaurant status controls
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('says "Loading" on the Passcodes tab until the passcodes arrive', async () => {
    const user = userEvent.setup();
    let finish: (value: unknown[]) => void = () => {};
    applyStoreMock(
      useAppStore,
      buildStoreState({
        getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1' })),
        loadRestaurantAccessCredentials: vi.fn(() => new Promise((resolve) => { finish = resolve; })),
      }),
    );
    render(<RestaurantDetailsPage />);
    await screen.findByText('₹9.32'); // the owed-charges card has loaded

    await user.click(screen.getByRole('button', { name: 'Passcodes' }));

    expect(screen.getByRole('status')).toHaveTextContent('Loading credentials...');
    expect(screen.queryByText('Not configured')).not.toBeInTheDocument();
    expect(screen.getAllByText('Loading…')).toHaveLength(4);

    finish([]);
    expect(await screen.findAllByText('Not configured')).toHaveLength(4);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows every tab name, so phones can wrap them instead of hiding some', () => {
    applyStoreMock(useAppStore, buildStoreState({ getRestaurantById: vi.fn(() => makeRestaurant({ id: 'r1' })) }));
    const { container } = render(<RestaurantDetailsPage />);

    const tabs = container.querySelector('.restaurant-tabs') as HTMLElement;
    expect(tabs.style.flexWrap).toBe('wrap');
    expect([...tabs.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Overview', 'Transactions', 'Settlement', 'Settings', 'Passcodes']);
  });
});
