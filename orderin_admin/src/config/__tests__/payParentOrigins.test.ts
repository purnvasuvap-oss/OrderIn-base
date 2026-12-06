import { getAllowedParentOrigins, isAllowedParentOrigin, resolveParentOrigin } from '../payParentOrigins';

const setEmbedded = (referrer: string) => {
  Object.defineProperty(window, 'parent', { value: {}, configurable: true });
  Object.defineProperty(document, 'referrer', { value: referrer, configurable: true });
};

describe('payParentOrigins (brief C2)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(window, 'parent', { value: window, configurable: true });
    Object.defineProperty(document, 'referrer', { value: '', configurable: true });
  });

  it('allows the seven OrderIn customer sites by default', () => {
    expect(isAllowedParentOrigin('https://orderin-green-customer.web.app')).toBe(true);
    expect(isAllowedParentOrigin('https://orderin-olive-cstmr.firebaseapp.com')).toBe(true);
    expect(getAllowedParentOrigins()).toHaveLength(14);
  });

  it('rejects any other origin', () => {
    expect(isAllowedParentOrigin('https://evil.example')).toBe(false);
    expect(isAllowedParentOrigin('https://orderin-green-customer.web.app.evil.example')).toBe(false);
  });

  it('uses VITE_ALLOWED_PARENT_ORIGINS instead of the defaults when set', () => {
    vi.stubEnv('VITE_ALLOWED_PARENT_ORIGINS', 'https://order.buyer.com/, https://menu.buyer.com');
    expect(isAllowedParentOrigin('https://order.buyer.com')).toBe(true);
    expect(isAllowedParentOrigin('https://menu.buyer.com')).toBe(true);
    expect(isAllowedParentOrigin('https://orderin-green-customer.web.app')).toBe(false);
  });

  it('returns null when the page is not embedded', () => {
    expect(resolveParentOrigin()).toBeNull();
  });

  it('returns the parent origin from the referrer when it is allowed', () => {
    setEmbedded('https://orderin-customers.web.app/payments?table=3');
    expect(resolveParentOrigin()).toBe('https://orderin-customers.web.app');
  });

  it('returns null when an unknown site embeds /pay', () => {
    setEmbedded('https://evil.example/frame.html');
    expect(resolveParentOrigin()).toBeNull();
  });
});
