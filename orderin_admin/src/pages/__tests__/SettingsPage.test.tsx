import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage as RawSettingsPage } from '../SettingsPage';
import { useAppStore } from '../../store';
import { applyStoreMock, buildStoreState, makeRestaurant } from '../../test/mockStore';

const SettingsPage = () => <MemoryRouter><RawSettingsPage /></MemoryRouter>;

vi.mock('../../store', () => ({ useAppStore: vi.fn() }));

// Firestore: each restaurant's billing doc, and the platform support email.
const { docs, setDocSpy } = vi.hoisted(() => ({ docs: {} as Record<string, unknown>, setDocSpy: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (path: string, next: (s: unknown) => void) => {
    const data = docs[path];
    next({ exists: () => data !== undefined, data: () => data });
    return () => {};
  },
  setDoc: (...args: unknown[]) => { setDocSpy(...args); return Promise.resolve(); },
  serverTimestamp: () => 'ts',
}));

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
  db: {},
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
    setDocSpy.mockReset();
    for (const k of Object.keys(docs)) delete docs[k];
    docs['Restaurant/r1/settings/billing'] = { platformFee: { enabled: true, label: 'Platform charge', mode: 'percent', value: 5, appliesTo: ['Online'], tax: { label: 'GST', rate: 18, included: false } } };
    applyStoreMock(useAppStore, buildStoreState({
      restaurants: [
        makeRestaurant({ id: 'r1', Restaurant_name: 'Crimson Kitchen', account: '123456789012', IFSC: 'HDFC0001234' }),
        makeRestaurant({ id: 'r2', Restaurant_name: 'Olive Cafe', account: '', IFSC: '' }),
      ],
    }));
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
  });

  it('lists every restaurant with its platform charge and GST', () => {
    render(<SettingsPage />);
    const table = screen.getByTestId('platform-fees');
    expect(table).toHaveTextContent('Crimson Kitchen');
    expect(table).toHaveTextContent('5% of items');
    expect(table).toHaveTextContent('GST 18% added');
    expect(table).toHaveTextContent('Olive Cafe');
  });

  it('applies one rate to every restaurant after a confirm', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<SettingsPage />);
    await user.click(screen.getByRole('button', { name: 'Apply to all restaurants' }));
    expect(setDocSpy).toHaveBeenCalledTimes(2);
    expect(setDocSpy.mock.calls[0][0]).toBe('Restaurant/r1/settings/billing');
    expect(setDocSpy.mock.calls[0][1].platformFee).toMatchObject({ mode: 'percent', value: 5, tax: { label: 'GST', rate: 18, included: false } });
    expect(await screen.findByText('Saved for all 2 restaurants.')).toBeInTheDocument();
  });

  it('shows the support email, with the default when none is saved', () => {
    render(<SettingsPage />);
    expect(screen.getByTestId('support-email')).toHaveTextContent('purnvasu.vap@gmail.com');
  });

  it('shows settlement accounts masked, and flags missing bank details', () => {
    render(<SettingsPage />);
    const table = screen.getByTestId('settlement-details');
    expect(table).toHaveTextContent('•••• 9012');
    expect(table).not.toHaveTextContent('123456789012');
    expect(table).toHaveTextContent('Bank details missing');
  });

  it('no longer says more settings are coming', () => {
    render(<SettingsPage />);
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });
});
