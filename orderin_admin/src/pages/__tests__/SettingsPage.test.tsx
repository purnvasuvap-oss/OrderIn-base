import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPage } from '../SettingsPage';

// The reset call is recorded by a spy, but the promise comes from a plain function:
// a rejected promise held in a vi.fn's results is reported by Vitest as a failure.
const { mockSendReset, resetOutcome } = vi.hoisted(() => ({
  mockSendReset: vi.fn(),
  resetOutcome: { fail: false },
}));

vi.mock('../../layouts/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-layout">{children}</div>,
}));

vi.mock('../../config/firebase', () => ({
  auth: { currentUser: { email: 'owner@example.com' } },
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (authArg: { currentUser: unknown }, cb: (u: unknown) => void) => {
    cb(authArg.currentUser);
    return () => {};
  },
  sendPasswordResetEmail: (...args: unknown[]) => {
    mockSendReset(...args);
    return resetOutcome.fail ? Promise.reject({ code: 'auth/network-request-failed' }) : Promise.resolve();
  },
}));

describe('SettingsPage', () => {
  beforeEach(() => {
    mockSendReset.mockReset();
    resetOutcome.fail = false;
  });

  it('matches the snapshot', () => {
    const { asFragment } = render(<SettingsPage />);
    expect(asFragment()).toMatchSnapshot();
  });

  it('shows the signed-in admin email from Firebase Auth', () => {
    render(<SettingsPage />);
    expect(screen.getByTestId('admin-email')).toHaveTextContent('owner@example.com');
  });

  it('sends a password reset email to that address and confirms it', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(mockSendReset).toHaveBeenCalledWith(expect.anything(), 'owner@example.com');
    expect(await screen.findByRole('status')).toHaveTextContent('Reset link sent to owner@example.com');
  });

  it('shows an error when the reset email fails', async () => {
    resetOutcome.fail = true;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not send the reset email');
    expect(errorSpy).toHaveBeenCalled();
  });

  it('does not show the unfinished controls', () => {
    render(<SettingsPage />);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    for (const label of ['Save Changes', 'Two-Factor Authentication', 'Export My Data', 'Delete Account']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('More settings coming soon.')).toBeInTheDocument();
  });
});
