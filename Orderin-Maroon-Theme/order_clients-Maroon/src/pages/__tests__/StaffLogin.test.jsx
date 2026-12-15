import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import StaffLogin from '../StaffLogin';
import { verifySectionPasscode } from '../../firebase';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../firebase', () => ({ verifySectionPasscode: vi.fn() }));
vi.mock('../../services/staffService', () => ({
  authenticateStaffPin: vi.fn(),
  STAFF_MANAGER_ROLES: ['Admin', 'General Manager'],
}));
import { authenticateStaffPin } from '../../services/staffService';

const renderPage = () =>
  render(
    <MemoryRouter>
      <StaffLogin />
    </MemoryRouter>,
  );

describe('StaffLogin', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockNavigate.mockReset();
    verifySectionPasscode.mockReset();
    authenticateStaffPin.mockReset();
    authenticateStaffPin.mockResolvedValue(null);
  });

  it("opens Staff Management with a General Manager's staff PIN", async () => {
    const user = userEvent.setup();
    authenticateStaffPin.mockResolvedValue({ id: 'gm1', name: 'Manager', role: 'General Manager' });
    renderPage();
    await user.type(screen.getByPlaceholderText('Enter PIN'), '5678');
    await user.click(screen.getByRole('button', { name: 'Enter' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/staff-management', { replace: true }));
    expect(sessionStorage.getItem('staffAuth')).toBe('true');
    expect(sessionStorage.getItem('staffRole')).toBe('General Manager');
    expect(verifySectionPasscode).not.toHaveBeenCalled();
  });

  it("does not open Staff Management with a floor staff PIN", async () => {
    const user = userEvent.setup();
    authenticateStaffPin.mockResolvedValue({ id: 'f1', name: 'Floor', role: 'Floor' });
    verifySectionPasscode.mockResolvedValue(false);
    renderPage();
    await user.type(screen.getByPlaceholderText('Enter PIN'), '2222');
    await user.click(screen.getByRole('button', { name: 'Enter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("can't manage staff");
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('staffAuth')).toBeNull();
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong PIN');
  });

  it('goes back to the dashboard from the back button', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Back to Dashboard/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true });
  });
});
