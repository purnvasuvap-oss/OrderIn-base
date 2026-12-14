import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CartProvider, useCart } from '../CartContext';

// Gayatri's test (9 Dec): after visiting the Menu, + and − in the cart did
// nothing, because the "menu:loaded" refresh dropped each line's cartKey.
const dish = { id: 'd1', name: 'Paneer Tikka', price: '₹200', image: 'paneer.jpg' };
const large = { group: 'Size', label: 'Large', price: 40 };

const wrapper = ({ children }) => (
  <MemoryRouter>
    <CartProvider>{children}</CartProvider>
  </MemoryRouter>
);

const menuLoaded = (products) => {
  window.__menu_products__ = products;
  window.dispatchEvent(new CustomEvent('menu:loaded'));
};

describe('CartContext after the menu loads', () => {
  beforeEach(() => {
    localStorage.clear();
    delete window.__menu_products__;
  });

  it('keeps cartKey, options and price, so + and − still work', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart(dish, 1, '', [large]));
    const { cartKey } = result.current.cartItems[0];
    expect(cartKey).toBeTruthy();

    act(() => menuLoaded([{ id: 'd1', name: 'Paneer Tikka', price: '₹200', image: 'new.jpg' }]));
    expect(result.current.cartItems[0]).toMatchObject({ cartKey, selectedOptions: [large], effectivePrice: 240, image: 'new.jpg' });

    act(() => result.current.updateQuantity(cartKey, 3));
    expect(result.current.cartItems[0].quantity).toBe(3);
    expect(result.current.getTotalPrice()).toBe('720.00');

    act(() => result.current.updateQuantity(cartKey, 0));
    expect(result.current.cartItems[0].quantity).toBe(1);
  });

  it('ignores an empty key instead of changing every line', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart(dish, 2, '', []));
    act(() => result.current.addToCart({ name: 'Lassi', price: '₹60' }, 1, '', []));

    act(() => result.current.updateQuantity(undefined, 9));
    act(() => result.current.removeFromCart(undefined));
    expect(result.current.cartItems.map((l) => l.quantity)).toEqual([2, 1]);
  });

  it('gives a key back to a saved line that lost it', () => {
    localStorage.setItem('cart_items', JSON.stringify([{ name: 'Paneer Tikka', price: '₹200', quantity: 2, image: 'p.jpg' }]));
    const { result } = renderHook(() => useCart(), { wrapper });
    const [line] = result.current.cartItems;
    expect(line.cartKey).toBe('Paneer Tikka');

    act(() => result.current.updateQuantity(line.cartKey, 4));
    expect(result.current.cartItems[0].quantity).toBe(4);
  });

  it('does not lose a tap when two adds come together', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart(dish, 1, '', []);
      result.current.addToCart(dish, 1, '', []);
    });
    expect(result.current.cartItems).toHaveLength(1);
    expect(result.current.cartItems[0].quantity).toBe(2);
  });
});
