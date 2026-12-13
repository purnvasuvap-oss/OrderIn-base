import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RestaurantsPage } from '../RestaurantsPage';
import { useAppStore } from '../../store';
import { applyStoreMock, buildStoreState, makeRestaurant, makeTransaction } from '../../test/mockStore';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../store', () => ({ useAppStore: vi.fn() }));
vi.mock('../../layouts/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-layout">{children}</div>,
}));

describe('RestaurantsPage', () => {
  beforeEach(() => {
    applyStoreMock(useAppStore, buildStoreState());
  });

  it('matches the snapshot when there are no restaurants', () => {
    const { asFragment } = render(<RestaurantsPage />);
    expect(asFragment()).toMatchSnapshot();
  });

  it('says "Loading restaurants…", not "No data available", before the first load (PR #9 rectification, item 5)', () => {
    applyStoreMock(useAppStore, buildStoreState({ hasLoadedRestaurants: false, hasLoadedTransactions: false }));
    render(<RestaurantsPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading restaurants…');
    expect(screen.queryByText('No data available')).not.toBeInTheDocument();
  });

  it('shows Loading in the order columns until the orders are in', () => {
    applyStoreMock(useAppStore, buildStoreState({ restaurants: [makeRestaurant({ id: 'r1' })], hasLoadedTransactions: false, txReadyByRestaurant: { r1: true } }));
    render(<RestaurantsPage />);
    expect(screen.getAllByText('Loading…').length).toBeGreaterThanOrEqual(3);
  });

  it('holds "Loading restaurants…" until every restaurant\'s orders and revenue are in (no 0 / ₹0.00 flash)', () => {
    const restaurants = [makeRestaurant({ id: 'r1', Restaurant_name: 'Alpha' }), makeRestaurant({ id: 'r2', Restaurant_name: 'Beta' })];
    applyStoreMock(useAppStore, buildStoreState({ restaurants, hasLoadedTransactions: true, txReadyByRestaurant: { r1: true } }));
    const { unmount } = render(<RestaurantsPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading restaurants…');
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.queryByText('₹0.00')).not.toBeInTheDocument();
    unmount();

    applyStoreMock(useAppStore, buildStoreState({ restaurants, hasLoadedTransactions: true, txReadyByRestaurant: { r1: true, r2: true } }));
    render(<RestaurantsPage />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
  });

  it('renders the heading and the search box', () => {
    render(<RestaurantsPage />);

    expect(screen.getByRole('heading', { name: 'Restaurants' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search by name, code, or city...')).toBeInTheDocument();
  });

  it('renders a row for every restaurant in the store', () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [
          makeRestaurant({ id: 'r1', Restaurant_name: 'Pizza Place', city: 'Chennai' }),
          makeRestaurant({ id: 'r2', code: 'REST02', Restaurant_name: 'Burger Barn', city: 'Delhi' }),
        ],
      }),
    );

    render(<RestaurantsPage />);

    expect(screen.getByText('Pizza Place')).toBeInTheDocument();
    expect(screen.getByText('Burger Barn')).toBeInTheDocument();
  });

  it('filters the table as the user types in the search box', async () => {
    const user = userEvent.setup();
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [
          makeRestaurant({ id: 'r1', Restaurant_name: 'Pizza Place' }),
          makeRestaurant({ id: 'r2', code: 'REST02', Restaurant_name: 'Burger Barn' }),
        ],
      }),
    );
    render(<RestaurantsPage />);

    await user.type(screen.getByPlaceholderText('Search by name, code, or city...'), 'burger');

    expect(screen.queryByText('Pizza Place')).not.toBeInTheDocument();
    expect(screen.getByText('Burger Barn')).toBeInTheDocument();
  });

  it('navigates to the restaurant detail route when a row is clicked', async () => {
    const user = userEvent.setup();
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [makeRestaurant({ id: 'r1', code: 'REST01', Restaurant_name: 'Pizza Place' })],
      }),
    );
    render(<RestaurantsPage />);

    await user.click(within(screen.getByText('Pizza Place').closest('tr')!).getByText('Pizza Place'));

    expect(mockNavigate).toHaveBeenCalledWith('/restaurants/REST01');
  });

  it('shows volume and earnings with two decimals', () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [makeRestaurant({ id: 'r1', Restaurant_name: 'Pizza Place' })],
        getRestaurantTransactions: vi.fn(() => [
          makeTransaction({ paymentMethod: 'online', grossAmount: 2000, netPlatformEarnings: 21.3519 }),
          makeTransaction({ paymentMethod: 'online', grossAmount: 755, netPlatformEarnings: 8 }),
        ]),
      }),
    );
    render(<RestaurantsPage />);

    const row = screen.getByText('Pizza Place').closest('tr')!;
    expect(within(row).getByText('₹2755.00')).toBeInTheDocument();
    expect(within(row).getByText('₹29.35')).toBeInTheDocument();
  });
});
