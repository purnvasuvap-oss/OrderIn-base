import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { getDoc } from 'firebase/firestore';
import About from '../About';
import { resetRestaurantProfileCache } from '../../hooks/useRestaurantProfile';
import OrderInAbout from '../OrderInAbout';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});

const renderCmp = (Cmp) =>
  render(
    <MemoryRouter>
      <Cmp />
    </MemoryRouter>,
  );

const PROFILE = {
  Restaurant_name: 'Test Bistro',
  about: 'Home-style food since 1999.',
  address: '1 Test Road',
  phone: '+91 00000 00000',
  openingHours: '10 AM - 10 PM',
};

describe('About (restaurant)', () => {
  beforeEach(() => {
    resetRestaurantProfileCache();
    getDoc.mockResolvedValue({ exists: () => true, data: () => PROFILE });
  });

  it('matches the snapshot', async () => {
    const { asFragment } = renderCmp(About);
    await screen.findByRole('heading', { name: 'Test Bistro' });
    expect(asFragment()).toMatchSnapshot();
  });

  it('shows the profile from Firestore', async () => {
    renderCmp(About);
    expect(await screen.findByRole('heading', { name: 'Test Bistro' })).toBeInTheDocument();
    expect(screen.getByText('Home-style food since 1999.')).toBeInTheDocument();
    expect(screen.getByText('1 Test Road')).toBeInTheDocument();
    expect(screen.getByText('10 AM - 10 PM')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /\+91 00000 00000/ })).toHaveAttribute('href', 'tel:+910000000000');
  });

  it('shows no made-up details when the profile is empty', async () => {
    getDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    renderCmp(About);
    expect(await screen.findByText(/hasn't added its details yet/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByText(/Foodie|Main Street|98765/)).not.toBeInTheDocument();
  });

  it('navigates back to the menu from the back control', async () => {
    const user = userEvent.setup();
    renderCmp(About);
    await user.click(screen.getByRole('button', { name: /Back to Menu/i }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/menu'));
  });
});

describe('OrderInAbout', () => {
  it('matches the snapshot', () => {
    const { asFragment } = renderCmp(OrderInAbout);
    expect(asFragment()).toMatchSnapshot();
  });

  it('renders the About and Our Services sections', () => {
    renderCmp(OrderInAbout);
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Our Services' })).toBeInTheDocument();
  });

  it('navigates home from the back control', async () => {
    const user = userEvent.setup();
    renderCmp(OrderInAbout);
    await user.click(screen.getByRole('button', { name: /Back to Menu/i }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/menu'));
  });
});
