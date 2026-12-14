// GENERATED from shared/staff/features/pages/__tests__/StaffLogin.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import StaffLogin from '../StaffLogin';
import { verifySectionPasscode } from '../../firebase';
import { authenticateStaffPin, permissionsForRole } from '../../services/staffService';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../firebase', () => ({ verifySectionPasscode: vi.fn() }));
vi.mock('../../services/staffService', () => ({
  authenticateStaffPin: vi.fn().mockResolvedValue(null),
  permissionsForRole: vi.fn(() => ({ permissions: [], can: () => false })),
  STAFF_PERMISSIONS: { manageStaff: 'staff.manage' },
}));

const renderPage = () =>
  render(
    <MemoryRouter>
      <StaffLogin />
    </MemoryRouter>,
  );

describe('StaffLogin', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockNavigate.mockClear();
    verifySectionPasscode.mockReset();
    authenticateStaffPin.mockReset().mockResolvedValue(null);
    permissionsForRole.mockImplementation(() => ({ permissions: [], can: () => false }));
  });

  const submitPin = async (pin) => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByPlaceholderText('Enter PIN'), pin);
    await user.click(screen.getByRole('button', { name: 'Enter' }));
  };

  it('tells a staff member without manager rights to use the staff portal', async () => {
    authenticateStaffPin.mockResolvedValue({ id: 's1', role: 'Waiter' });
    verifySectionPasscode.mockResolvedValue(false);
    await submitPin('2468');

    expect(await screen.findByRole('alert')).toHaveTextContent('belongs to a staff account');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('staffAuth')).toBeNull();
  });

  it('opens Staff Management when a staff PIN is also the manager passcode', async () => {
    authenticateStaffPin.mockResolvedValue({ id: 's1', role: 'Waiter' });
    verifySectionPasscode.mockResolvedValue(true);
    await submitPin('2468');

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/staff-management', { replace: true }));
    expect(verifySectionPasscode).toHaveBeenCalledWith('StaffAccess', '2468');
    expect(sessionStorage.getItem('staffRole')).toBe('General Manager');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens Staff Management for a manager staff PIN without asking for the passcode', async () => {
    authenticateStaffPin.mockResolvedValue({ id: 'm1', role: 'General Manager' });
    permissionsForRole.mockImplementation(() => ({ permissions: ['staff.manage'], can: () => true }));
    await submitPin('1357');

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/staff-management', { replace: true }));
    expect(sessionStorage.getItem('staffId')).toBe('m1');
    expect(verifySectionPasscode).not.toHaveBeenCalled();
  });

  it('counts a wrong PIN and locks after five tries', async () => {
    verifySectionPasscode.mockResolvedValue(false);
    const user = userEvent.setup();
    renderPage();
    const field = screen.getByPlaceholderText('Enter PIN');
    const enter = screen.getByRole('button', { name: 'Enter' });

    await user.type(field, '0000');
    await user.click(enter);
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong PIN');
    for (let i = 0; i < 4; i += 1) {
      await user.type(field, '0000');
      await user.click(enter);
    }
    await waitFor(() => expect(verifySectionPasscode).toHaveBeenCalledTimes(5));
    await user.click(enter);
    expect(verifySectionPasscode).toHaveBeenCalledTimes(5);
    expect(screen.getByRole('alert')).toHaveTextContent('Too many wrong PINs');
  });

  it('matches the snapshot', () => {
    const { asFragment } = renderPage();
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the staff section heading and the PIN field', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Staff Management Login' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter PIN')).toBeInTheDocument();
  });

  it('grants staff access on a correct passcode', async () => {
    const user = userEvent.setup();
    verifySectionPasscode.mockResolvedValue(true);
    renderPage();

    await user.type(screen.getByPlaceholderText('Enter PIN'), '4321');
    await user.click(screen.getByRole('button', { name: 'Enter' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/staff-management', { replace: true }));
    expect(sessionStorage.getItem('staffAuth')).toBe('true');
  });

  it('alerts on a wrong passcode', async () => {
    const user = userEvent.setup();
    verifySectionPasscode.mockResolvedValue(false);
    renderPage();

    await user.type(screen.getByPlaceholderText('Enter PIN'), '0000');
    await user.click(screen.getByRole('button', { name: 'Enter' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong PIN. Enter the manager PIN');
    expect(screen.getByPlaceholderText('Enter PIN')).toHaveValue('');
  });

  it('shows a spinner while the PIN is checked, and a message if the check fails', async () => {
    let finish;
    verifySectionPasscode.mockImplementation(() => new Promise((resolve, reject) => { finish = reject; }));
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByPlaceholderText('Enter PIN'), '1111');
    await user.click(screen.getByRole('button', { name: 'Enter' }));
    const button = await screen.findByRole('button', { name: /Checking/ });
    expect(button).toBeDisabled();
    expect(button.querySelector('.sub-spinner')).not.toBeNull();
    finish(new Error('offline'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check the PIN');
    expect(screen.getByRole('button', { name: 'Enter' })).toBeEnabled();
  });

  it('goes back to the dashboard from the back button', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Back to Dashboard/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true });
  });
});
