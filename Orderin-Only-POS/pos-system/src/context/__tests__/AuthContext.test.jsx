import { render, act } from '@testing-library/react';
import { AuthProvider, useAuth, WRONG_LOGIN, SIGN_IN_UNAVAILABLE } from '../AuthContext';

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
const mockVerifyAccessLogin = vi.fn();
vi.mock('../../lib/accessControl', () => ({
  verifyAccessLogin: (...a) => mockVerifyAccessLogin(...a),
  updateAccessPassword: vi.fn(),
}));
// A device-local demo account. The "hash" check below is a stand-in: these
// tests are about which path is taken, not about hashing.
const localUsers = [{ id: 'usr_cashier', username: 'cashier', role: 'cashier', status: 'active', passwordHash: 'h:local-pass' }];
vi.mock('../../lib/db', () => ({
  STORES: { users: 'users' },
  getAll: vi.fn(async () => localUsers),
  putOne: vi.fn(async () => {}),
}));
vi.mock('../../lib/auth', () => ({
  verifyPassword: vi.fn(async (pw, hash) => hash === `h:${pw}`),
  hashPassword: vi.fn(async (pw) => `h:${pw}`),
  ROLE_HOME: { cashier: '/pos', admin: '/dashboard' },
}));
vi.mock('../../lib/repo', () => ({ logAudit: vi.fn() }));
vi.mock('../../lib/sync', () => ({ enqueueSync: vi.fn() }));

let auth;
function Grab() {
  auth = useAuth();
  return null;
}
const mount = async () => {
  await act(async () => { render(<AuthProvider><Grab /></AuthProvider>); });
  return auth;
};
const setOnline = (value) => vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('POS sign-in when the server errors', () => {
  it('online: refuses with the friendly text and never tries the device accounts', async () => {
    setOnline(true);
    mockVerifyAccessLogin.mockRejectedValue(Object.assign(new Error('internal'), { code: 'functions/internal' }));
    const { login } = await mount();
    let res;
    await act(async () => { res = await login('cashier', 'local-pass'); });
    expect(res).toEqual({ ok: false, error: SIGN_IN_UNAVAILABLE });
    expect(localStorage.getItem('orderin_pos_session')).toBeNull();
  });

  it('offline: the device demo account still signs in', async () => {
    setOnline(false);
    mockVerifyAccessLogin.mockRejectedValue(new Error('network'));
    const { login } = await mount();
    let res;
    await act(async () => { res = await login('cashier', 'local-pass'); });
    expect(res.ok).toBe(true);
    expect(res.home).toBe('/pos');
  });

  it('offline: unknown username and wrong password get the same text', async () => {
    setOnline(false);
    mockVerifyAccessLogin.mockRejectedValue(new Error('network'));
    const { login } = await mount();
    let unknown; let wrong;
    await act(async () => { unknown = await login('nobody', 'x'); });
    await act(async () => { wrong = await login('cashier', 'not-it'); });
    expect(unknown).toEqual({ ok: false, error: WRONG_LOGIN });
    expect(wrong).toEqual({ ok: false, error: WRONG_LOGIN });
  });
});

describe('POS sign-in when the server answers', () => {
  it('a refusal shows the server text (for example a lockout) and never falls back', async () => {
    setOnline(true);
    mockVerifyAccessLogin.mockResolvedValue({ valid: false, message: 'Too many wrong tries. Try again in 15 minutes.' });
    const { login } = await mount();
    let res;
    await act(async () => { res = await login('cashier', 'local-pass'); });
    expect(res).toEqual({ ok: false, error: 'Too many wrong tries. Try again in 15 minutes.' });
  });

  it('a refusal with no text says "Wrong username or password."', async () => {
    setOnline(true);
    mockVerifyAccessLogin.mockResolvedValue({ valid: false });
    const { login } = await mount();
    let res;
    await act(async () => { res = await login('cashier', 'x'); });
    expect(res).toEqual({ ok: false, error: WRONG_LOGIN });
  });

  it('a server login signs in with the server role', async () => {
    setOnline(true);
    mockVerifyAccessLogin.mockResolvedValue({ valid: true, role: 'admin', collectionName: 'mainLogin', docId: 'admin', username: 'admin' });
    const { login } = await mount();
    let res;
    await act(async () => { res = await login('admin', 'whatever'); });
    expect(res.ok).toBe(true);
    expect(res.user.role).toBe('admin');
    expect(res.user.source).toBe('accessControl');
  });
});
