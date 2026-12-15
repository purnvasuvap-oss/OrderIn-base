import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ItemDetails from '../ItemDetails';

const mockNavigate = vi.fn();
let mockParams = { id: 'dosa' };
let mockLocation = { state: null, pathname: '/item/dosa', search: '' };
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useParams: () => mockParams,
    useLocation: () => mockLocation,
  };
});
vi.mock('../../Footer/Footer', () => ({ default: () => <div data-testid="footer" /> }));

const addToCart = vi.fn();
vi.mock('../../context/CartContext', () => ({
  useCart: () => ({ cartItems: [], addToCart }),
}));

const item = {
  id: 'dosa',
  name: 'Masala Dosa',
  price: '₹120',
  description: 'Crispy rice crepe',
  image: 'https://example.com/dosa.png',
  availability: 'Yes',
};

const renderDetails = () =>
  render(
    <MemoryRouter>
      <ItemDetails setIsLoading={vi.fn()} />
    </MemoryRouter>,
  );

describe('ItemDetails', () => {
  beforeEach(() => {
    mockParams = { id: 'dosa' };
    mockLocation = { state: { item }, pathname: '/item/dosa', search: '' };
  });

  it('matches the snapshot', () => {
    const { asFragment } = renderDetails();
    expect(asFragment()).toMatchSnapshot();
  });

  it('offers no made-up customizations, rating or prep time for a plain item', () => {
    renderDetails();
    expect(screen.queryByRole('heading', { name: 'Customize' })).not.toBeInTheDocument();
    expect(screen.queryByText('Spice Level')).not.toBeInTheDocument();
    expect(screen.queryByText('4.6')).not.toBeInTheDocument();
    expect(screen.queryByText(/15–20 min/)).not.toBeInTheDocument();
  });

  it("shows the item's own customizations", () => {
    mockLocation = {
      state: { item: { ...item, customizations: [{ id: 'spice', label: 'Spice', options: ['Mild', 'Hot'] }] } },
      pathname: '/item/dosa',
      search: '',
    };
    renderDetails();
    expect(screen.getByRole('heading', { name: 'Customize' })).toBeInTheDocument();
    expect(screen.getByText('Spice')).toBeInTheDocument();
  });

  it('renders the item title, description and total price from router state', () => {
    renderDetails();
    expect(screen.getByRole('heading', { name: 'Masala Dosa' })).toBeInTheDocument();
    expect(screen.getByText('Crispy rice crepe')).toBeInTheDocument();
    expect(screen.getByText('₹120.00')).toBeInTheDocument();
  });

  it('increments the quantity and updates the total price', async () => {
    const user = userEvent.setup();
    renderDetails();

    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));

    expect(screen.getByText('₹240.00')).toBeInTheDocument();
  });

  it('adds the item to the cart through the instructions modal', async () => {
    const user = userEvent.setup();
    renderDetails();

    await user.click(screen.getByRole('button', { name: /Add to Cart/ }));
    // instructions modal opens; confirm without notes
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(addToCart).toHaveBeenCalledWith(item, 1, '', expect.anything());
  });

  it('shows the loading state while an item without router state is fetched', () => {
    mockLocation = { state: null, pathname: '/item/dosa', search: '' };
    renderDetails();
    expect(screen.getByText('Loading item details…')).toBeInTheDocument();
  });
});
