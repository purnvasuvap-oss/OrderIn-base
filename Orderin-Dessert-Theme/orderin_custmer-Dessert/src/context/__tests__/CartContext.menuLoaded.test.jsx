import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CartProvider, useCart } from '../CartContext';

const wrapper = ({ children }) => (
  <MemoryRouter>
    <CartProvider>{children}</CartProvider>
  </MemoryRouter>
);

describe('CartContext after the menu loads', () => {
  beforeEach(() => {
    localStorage.clear();
    delete window.__menu_products__;
  });

  it('keeps each line as it is; a dish with a similar name never replaces it', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart({ name: 'Coke', price: '₹40', image: 'coke.jpg' }, 2, 'no ice'));

    act(() => {
      window.__menu_products__ = [{ id: 'd9', name: 'Coke Float', price: '₹90', image: 'float.jpg' }];
      window.dispatchEvent(new CustomEvent('menu:loaded'));
    });
    expect(result.current.cartItems[0]).toMatchObject({ name: 'Coke', price: '₹40', quantity: 2, instructions: 'no ice', image: 'coke.jpg' });

    act(() => result.current.updateQuantity('Coke', 3));
    expect(result.current.cartItems[0].quantity).toBe(3);
  });

  it('ignores an empty name instead of changing every line', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart({ name: 'Coke', price: '₹40' }, 2, ''));
    act(() => result.current.updateQuantity(undefined, 9));
    act(() => result.current.removeFromCart(''));
    expect(result.current.cartItems.map((l) => l.quantity)).toEqual([2]);
  });
});
