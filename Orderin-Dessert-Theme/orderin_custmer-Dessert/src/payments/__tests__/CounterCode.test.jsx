import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import CounterCode from '../CounterCode';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
const mockCancel = vi.fn().mockResolvedValue(undefined);
vi.mock('../../utils/orderCleanupUtils', () => ({ safeDeleteUnpaidOrders: (...args) => mockCancel(...args) }));
vi.mock('../../context/CartContext', () => ({
  useCart: () => ({ orderHistory: [{ id: 42 }], markPaymentSuccessful: vi.fn() }),
}));

const renderPage = () =>
  render(
    <MemoryRouter>
      <CounterCode setIsLoading={vi.fn()} />
    </MemoryRouter>,
  );

describe('CounterCode', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('matches the snapshot', () => {
    const { asFragment } = renderPage();
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the verification heading and four digit inputs', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Payment Verification' })).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Counter code digit/)).toHaveLength(4);
  });

  it('shows the current order id in the summary', () => {
    renderPage();
    expect(screen.getByText('#42')).toBeInTheDocument();
  });

  it('accepts a digit into the first input', async () => {
    const user = userEvent.setup();
    renderPage();
    const first = screen.getByLabelText('Counter code digit 1');

    await user.type(first, '5');

    expect(first).toHaveValue('5');
  });

  it('navigates back to the cart from the Back button', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Back to Cart' }));

    expect(mockNavigate).toHaveBeenCalled();
  });

  it('Back cancels only the order on this page, after asking', async () => {
    const user = userEvent.setup();
    localStorage.setItem('user', JSON.stringify({ phone: '+910000000000' }));
    localStorage.setItem('orderin_countercode_orderId', 'ORD-7');
    mockCancel.mockClear();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Back to Cart' }));
    expect(mockCancel).not.toHaveBeenCalled(); // the diner said no

    await user.click(screen.getByRole('button', { name: 'Back to Cart' }));
    expect(mockCancel).toHaveBeenCalledTimes(1);
    expect(mockCancel).toHaveBeenCalledWith('+910000000000', 'ORD-7');
    confirm.mockRestore();
  });
});
