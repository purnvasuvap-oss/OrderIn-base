import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DashboardPage } from '../DashboardPage';
import { useAppStore } from '../../store';
import { applyStoreMock, buildStoreState, makeRestaurant, makeTransaction } from '../../test/mockStore';

vi.mock('../../store', () => ({ useAppStore: vi.fn() }));
vi.mock('../../layouts/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-layout">{children}</div>,
}));
// recharts renders an async ResponsiveContainer that needs layout; stub it to a plain box.
vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="chart">{children}</div>
    ),
    // Lists the bars as text, so the test can read what the chart was given.
    BarChart: ({ data }: { data: Array<{ id: string; name: string; volume: number }> }) => (
      <ol data-testid="top-restaurants">
        {data.map((row, i) => <li key={`${row.id}-${i}`}>{`${row.name}: ${row.volume}`}</li>)}
      </ol>
    ),
  };
});

describe('DashboardPage', () => {
  beforeEach(() => {
    applyStoreMock(useAppStore, buildStoreState());
  });

  it('matches the snapshot with empty data', () => {
    const { asFragment } = render(<DashboardPage />);
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the dashboard heading and stat labels', () => {
    render(<DashboardPage />);

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('Total Restaurants')).toBeInTheDocument();
    expect(screen.getByText('Total Transactions')).toBeInTheDocument();
    expect(screen.getByText('GST Payable')).toBeInTheDocument();
  });

  it('shows zeroed totals when there is no data', () => {
    render(<DashboardPage />);

    // Total Restaurants + Total Transactions both render "0"
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2);
  });

  it('counts paid orders in every channel, and the chips narrow it down', async () => {
    const user = userEvent.setup();
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [makeRestaurant({ id: 'r1' })],
        transactions: [
          makeTransaction({ id: 't1', paymentMethod: 'Online', grossAmount: 500, gst: 10, netPlatformEarnings: 40 }),
          makeTransaction({ id: 't2', paymentMethod: 'Cash', grossAmount: 300, gst: 0, netPlatformEarnings: 0 }),
          makeTransaction({ id: 't3', paymentMethod: 'Cash', grossAmount: 47.16, source: 'pos', netPlatformEarnings: 0 }),
          // Unpaid: not a sale.
          makeTransaction({ id: 't4', paymentMethod: 'Cash', grossAmount: 999, status: 'Pending', countsAsSale: false }),
        ],
      }),
    );

    render(<DashboardPage />);
    const total = () => screen.getByText('Total Transactions').parentElement as HTMLElement;
    expect(total()).toHaveTextContent('3');

    await user.click(screen.getByRole('button', { name: 'Online' }));
    expect(total()).toHaveTextContent('1');
    await user.click(screen.getByRole('button', { name: 'Cash & card' }));
    expect(total()).toHaveTextContent('1');
    await user.click(screen.getByRole('button', { name: 'POS' }));
    expect(total()).toHaveTextContent('1');
  });

  it('follows the date range picked in the top bar', () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [makeRestaurant({ id: 'r1' })],
        selectedDateRange: { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T23:59:59Z') },
        transactions: [
          makeTransaction({ id: 'old', createdAt: new Date('2026-02-01T10:00:00Z') }),
          makeTransaction({ id: 'dec1', createdAt: new Date('2026-12-10T10:00:00Z') }),
          makeTransaction({ id: 'dec2', paymentMethod: 'Cash', createdAt: new Date('2026-12-11T10:00:00Z') }),
        ],
      }),
    );
    render(<DashboardPage />);
    expect((screen.getByText('Total Transactions').parentElement as HTMLElement)).toHaveTextContent('2');
  });

  it('says Loading instead of 0 while orders load', () => {
    applyStoreMock(useAppStore, buildStoreState({ isLoadingTransactions: true }));
    render(<DashboardPage />);
    expect(screen.getAllByText('Loading…').length).toBe(4);
  });

  it('says Loading, not 0, before the first data arrives (PR #9 rectification, item 5)', () => {
    applyStoreMock(useAppStore, buildStoreState({ hasLoadedRestaurants: false, hasLoadedTransactions: false }));
    render(<DashboardPage />);
    // Total Restaurants and the four money/count tiles.
    expect(screen.getAllByText('Loading…').length).toBe(5);
    expect((screen.getByText('Total Transactions').parentElement as HTMLElement)).not.toHaveTextContent('0');
  });

  it('shows small totals in rupees instead of rounding them to 0', () => {
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: [makeRestaurant({ id: 'r1' })],
        transactions: [
          makeTransaction({ id: 't1', paymentMethod: 'online', grossAmount: 2832, gst: 120, netPlatformEarnings: 451.5 }),
        ],
      }),
    );

    render(<DashboardPage />);

    expect(screen.getByText('₹2.8K')).toBeInTheDocument();
    expect(screen.getByText('₹451.5')).toBeInTheDocument();
    expect(screen.getByText('₹120')).toBeInTheDocument();
    expect(screen.queryByText(/₹0(\.0)?[LK]/)).not.toBeInTheDocument();
  });

  it('shows every restaurant in the Top 10 chart, busiest first', () => {
    const names = ['Olive Café', 'Green Bowl', 'Maroon Kitchen', 'OrderIn', 'Stadium Snacks', 'Sugar Rush Desserts', 'Black Pepper Bar & Kitchen', 'OrderIn POS'];
    applyStoreMock(
      useAppStore,
      buildStoreState({
        restaurants: names.map((name, i) => makeRestaurant({ id: `r${i}`, code: `R${i}`, Restaurant_name: name })),
        transactions: [
          makeTransaction({ id: 't1', restaurantId: 'r2', paymentMethod: 'Online', grossAmount: 130.04 }),
          makeTransaction({ id: 't2', restaurantId: 'r6', paymentMethod: 'Online', grossAmount: 2000 }),
          makeTransaction({ id: 't3', restaurantId: 'r6', paymentMethod: 'Cash', grossAmount: 755 }),
          makeTransaction({ id: 't4', restaurantId: 'r2', paymentMethod: 'Online', grossAmount: 5000, status: 'Failed' }),
        ],
      }),
    );

    render(<DashboardPage />);

    const bars = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(bars).toHaveLength(8);
    expect(bars.slice(0, 2)).toEqual(['Black Pepper Bar & Kitchen: 2755', 'Maroon Kitchen: 130']);
    expect(bars.slice(2)).toEqual(['Green Bowl: 0', 'Olive Café: 0', 'OrderIn: 0', 'OrderIn POS: 0', 'Stadium Snacks: 0', 'Sugar Rush Desserts: 0']);
    expect(bars.join()).not.toContain('Unknown');
  });
});
