import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OnlinePayment from '../OnlinePayment';

// Brief C2: a forged PAYMENT_SUCCESS must not mark the order paid. Only a
// message sent by the payment iframe itself, from the iframe's own origin, counts.
const { markPaymentSuccessful, mockNavigate } = vi.hoisted(() => ({
  markPaymentSuccessful: vi.fn(),
  mockNavigate: vi.fn(),
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate, useLocation: () => ({ state: null, search: '' }) };
});
vi.mock('../../context/CartContext', () => ({
  useCart: () => ({ orderHistory: [], markPaymentSuccessful }),
}));

const SUCCESS = { type: 'PAYMENT_SUCCESS', razorpayPaymentId: 'pay_test', razorpayOrderId: 'order_test' };

const renderWithOrder = () => {
  sessionStorage.setItem('pendingOrderId', '77');
  const { container } = render(
    <MemoryRouter>
      <OnlinePayment setIsLoading={vi.fn()} />
    </MemoryRouter>,
  );
  const iframe = container.querySelector('iframe');
  return { iframe, payOrigin: new URL(iframe.src, window.location.href).origin };
};

const send = (data, init) =>
  act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, ...init }));
  });

describe('OnlinePayment message origin checks', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    markPaymentSuccessful.mockClear();
  });

  it('ignores PAYMENT_SUCCESS posted by the page itself (e.g. typed into the console)', async () => {
    renderWithOrder();
    await send(SUCCESS, { origin: window.location.origin, source: window });
    expect(markPaymentSuccessful).not.toHaveBeenCalled();
  });

  it('ignores PAYMENT_SUCCESS from the iframe window when the origin is wrong', async () => {
    const { iframe } = renderWithOrder();
    await send(SUCCESS, { origin: 'https://evil.example', source: iframe.contentWindow });
    expect(markPaymentSuccessful).not.toHaveBeenCalled();
  });

  it('ignores PAYMENT_SUCCESS with the right origin but not sent by the iframe', async () => {
    const { payOrigin } = renderWithOrder();
    await send(SUCCESS, { origin: payOrigin });
    expect(markPaymentSuccessful).not.toHaveBeenCalled();
  });

  it('accepts PAYMENT_SUCCESS sent by the payment iframe from its own origin', async () => {
    const { iframe, payOrigin } = renderWithOrder();
    await send(SUCCESS, { origin: payOrigin, source: iframe.contentWindow });
    expect(markPaymentSuccessful).toHaveBeenCalledTimes(1);
    expect(markPaymentSuccessful.mock.calls[0][0]).toBe('77');
  });
});
