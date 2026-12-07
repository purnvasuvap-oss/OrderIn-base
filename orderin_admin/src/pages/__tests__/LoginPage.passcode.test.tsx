import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginPage } from '../LoginPage';

// TODO C7: the admin passcode is checked by the server (auth-functions
// adminPasscodeCheck), with a lockout, instead of against the app bundle.
const mocks = vi.hoisted(() => ({
  checkAdminPasscode: vi.fn(),
  adminSignIn: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mocks.navigate };
});
vi.mock('../../lib/adminAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/adminAuth')>();
  return { ...actual, checkAdminPasscode: mocks.checkAdminPasscode, adminSignIn: mocks.adminSignIn };
});

describe('LoginPage: passcode checked on the server', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    sessionStorage.clear();
    vi.stubEnv('VITE_ADMIN_AUTH', '');
    vi.stubEnv('VITE_ADMIN_PASSCODE_CHECK', 'server');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('asks the server and enters only when it says yes', async () => {
    const user = userEvent.setup();
    mocks.checkAdminPasscode.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<LoginPage />);
    await user.type(screen.getByPlaceholderText('Enter your username'), 'admin');
    await user.type(screen.getByPlaceholderText('Enter your password'), 'nope');
    await user.click(screen.getByRole('button', { name: /Sign In/ }));
    expect(await screen.findByText(/Invalid username or password/)).toBeInTheDocument();
    expect(mocks.checkAdminPasscode).toHaveBeenCalledWith(expect.anything(), { username: 'admin', passcode: 'nope' });
    expect(sessionStorage.getItem('orderin_admin_auth')).toBeNull();

    await user.clear(screen.getByPlaceholderText('Enter your password'));
    await user.type(screen.getByPlaceholderText('Enter your password'), '123456789');
    await user.click(screen.getByRole('button', { name: /Sign In/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true }));
    expect(sessionStorage.getItem('orderin_admin_auth')).toBe('true');
  });

  it('shows the lockout message from the server', async () => {
    const user = userEvent.setup();
    mocks.checkAdminPasscode.mockRejectedValue({ code: 'functions/resource-exhausted', message: 'Too many attempts. Try again in 15 minutes.' });
    render(<LoginPage />);
    await user.type(screen.getByPlaceholderText('Enter your username'), 'admin');
    await user.type(screen.getByPlaceholderText('Enter your password'), '1');
    await user.click(screen.getByRole('button', { name: /Sign In/ }));
    expect(await screen.findByText('Too many attempts. Try again in 15 minutes.')).toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('Firebase sign-in plus the passcode as a screen lock', async () => {
    vi.stubEnv('VITE_ADMIN_AUTH', 'firebase');
    vi.stubEnv('VITE_ADMIN_SCREEN_LOCK', 'on');
    const user = userEvent.setup();
    mocks.adminSignIn.mockResolvedValue(undefined);
    mocks.checkAdminPasscode.mockResolvedValue(true);
    render(<LoginPage />);
    await user.type(screen.getByPlaceholderText('Enter your email or username'), 'owner@example.com');
    await user.type(screen.getByPlaceholderText('Enter your password'), 'pw');
    await user.click(screen.getByRole('button', { name: /Sign In/ }));
    const passcode = await screen.findByPlaceholderText('Enter the admin passcode');
    expect(screen.queryByPlaceholderText('Enter your email or username')).not.toBeInTheDocument();
    expect(mocks.navigate).not.toHaveBeenCalled();
    await user.type(passcode, '123456789');
    await user.click(screen.getByRole('button', { name: /Sign In/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/dashboard', { replace: true }));
    expect(mocks.checkAdminPasscode).toHaveBeenCalledWith(expect.anything(), { passcode: '123456789' });
  });
});
