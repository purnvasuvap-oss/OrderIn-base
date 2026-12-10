import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Login from '../login';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../firebaseConfig', () => ({ db: {}, auth: { currentUser: null } }));

const getDoc = vi.fn();
const setDoc = vi.fn().mockResolvedValue(undefined);
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDoc: (...a) => getDoc(...a),
  setDoc: (...a) => setDoc(...a),
  serverTimestamp: vi.fn(() => ({})),
}));
vi.mock('firebase/auth', () => ({ onAuthStateChanged: vi.fn(() => () => {}) }));

const renderLogin = () =>
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>,
  );

describe('Login', () => {
  beforeEach(() => {
    localStorage.clear();
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ status: 'Active' }) });
  });

  it('matches the snapshot', () => {
    const { asFragment } = renderLogin();
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the name and phone inputs', () => {
    renderLogin();
    expect(screen.getByPlaceholderText('Enter your name')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter phone number')).toBeInTheDocument();
  });

  it('enables the login button once an Active restaurant status loads', async () => {
    renderLogin();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled(), { timeout: 4000 });
  });

  it('shows a validation error when the phone number is missing', async () => {
    const user = userEvent.setup();
    renderLogin();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled(), { timeout: 4000 });

    await user.type(screen.getByPlaceholderText('Enter your name'), 'Asha');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByText('Please enter phone number')).toBeInTheDocument();
  });

  it('saves the user and navigates to the menu on a successful login', async () => {
    const user = userEvent.setup();
    renderLogin();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled(), { timeout: 4000 });

    await user.type(screen.getByPlaceholderText('Enter your name'), 'Asha');
    await user.type(screen.getByPlaceholderText('Enter phone number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/menu')));
    expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({ username: 'Asha' });
  });

  it('keeps the table from the link (/login?table=3) after logging in', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/login?table=3']}><Login /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled(), { timeout: 4000 });

    await user.type(screen.getByPlaceholderText('Enter your name'), 'Asha');
    await user.type(screen.getByPlaceholderText('Enter phone number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/menu?table=3'));
    expect(localStorage.getItem('tableNumber')).toBe('3');
  });

  it('disables login when the restaurant status is Off', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ status: 'Off' }) });
    const user = userEvent.setup();
    renderLogin();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled(), { timeout: 4000 });

    await user.type(screen.getByPlaceholderText('Enter your name'), 'Asha');
    await user.type(screen.getByPlaceholderText('Enter phone number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByText(/Restaurant is Off/)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('lets the diner tap Login before the status is back, then checks it', async () => {
    let answer;
    getDoc.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const user = userEvent.setup();
    renderLogin();
    const login = screen.getByRole('button', { name: 'Login' });
    expect(login).toBeEnabled();

    await user.type(screen.getByPlaceholderText('Enter your name'), 'Asha');
    await user.type(screen.getByPlaceholderText('Enter phone number'), '9876543210');
    await user.click(login);
    answer({ exists: () => true, data: () => ({ status: 'Off' }) });

    expect(await screen.findByText(/Restaurant is Off/)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows "Try again" when the status cannot be read, and recovers', async () => {
    getDoc.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    renderLogin();

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't check if the restaurant is open/);
    expect(screen.queryByRole('button', { name: 'Login' })).not.toBeInTheDocument();

    await user.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});
